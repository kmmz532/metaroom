// The buildings behind the portals. Each one shows where its gate leads, and the gate stands in its doorway.
import * as THREE from 'three';
import { bevelledBox } from 'metaroom/shapes.js';
import { proceduralTexture, seededRandom } from 'metaroom/procedural-texture.js';
import { surface } from 'metaroom/surfaces.js';
import { GATE_SETBACK, GATE_SITES, sitePoint } from './gate-sites.js';
import { tileBoxUV } from './kit.js';
import { masonryMaterial, material } from './materials.js';

const FRONT = -GATE_SETBACK;

// Placement on a site's own axes: x to the right, z towards the visitor, the gate at the origin.
export function onSite(kit, site) {
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), site.yaw);
  const sideways = Math.abs(Math.sin(site.yaw)) > 0.5;
  const local = new THREE.Quaternion(), angles = new THREE.Euler();
  function mesh(geometry, mat, x, y, z, rotation) {
    const at = sitePoint(site, x, z);
    const part = kit.mesh(geometry, mat, at.x, y, at.z);
    part.quaternion.copy(turn);
    if (rotation) part.quaternion.multiply(local.setFromEuler(angles.set(...rotation)));
    return part;
  }
  const footprint = add => (x, z, w, d, extent) => {
    const at = sitePoint(site, x, z);
    add(at.x, at.z, ...(sideways ? [d, w] : [w, d]), extent);
  };
  return {
    mesh,
    box: (x, y, z, w, h, d, mat, rotation) => tileBoxUV(mesh(bevelledBox(w, h, d), mat, x, y, z, rotation)),
    tube: (x, y, z, radius, length, mat, rotation, sides = 14) => mesh(kit.cylinder(radius, radius, length, sides), mat, x, y, z, rotation),
    solid: footprint(kit.solid),
    round: (x, z, radius, extent) => { const at = sitePoint(site, x, z); kit.round(at.x, at.z, radius, extent); }
  };
}
// The wall behind a gate and the frame around it, tall enough for the gate's sign.
export function doorway(at, frame, back, { half = 1.05, top = 2.95, jamb = 0.26, reach = 0.5 } = {}) {
  at.box(0, top / 2, FRONT + 0.03, half * 2, top, 0.05, back);
  for (const side of [-1, 1]) {
    at.box(side * (half + jamb / 2), top / 2, FRONT + reach / 2, jamb, top, reach, frame);
    at.solid(side * (half + jamb / 2), FRONT + reach / 2, jamb, reach);
  }
  at.box(0, top + jamb / 2, FRONT + reach / 2 + 0.03, half * 2 + jamb * 2 + 0.1, jamb, reach + 0.06, frame);
}
// A lit picture behind glass. The painter draws on a square of size pixels.
export function pane(key, { emissive = 0.5, roughness = 0.3, size = 256 } = {}, paint) {
  const map = proceduralTexture({ key: 'garden:pane:' + key, size, fill: '#202a30', paint: ctx => paint(ctx, seededRandom(key.length * 313 + 7)) });
  const mat = material(0xffffff, { map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: emissive, roughness });
  mat.userData.pane = true;
  return mat;
}
// Four bars around a window and any number of mullions.
function windowFrame(at, x, y, z, w, h, mat, columns = 1, rows = 1) {
  for (const side of [-1, 1]) {
    at.box(x + side * w / 2, y, z, 0.07, h + 0.07, 0.1, mat);
    at.box(x, y + side * h / 2, z, w + 0.07, 0.07, 0.1, mat);
  }
  for (let i = 1; i < columns; i++) at.box(x - w / 2 + w * i / columns, y, z, 0.035, h, 0.06, mat);
  for (let i = 1; i < rows; i++) at.box(x, y - h / 2 + h * i / rows, z, w, 0.035, 0.06, mat);
}

// The lobby: a glazed timber pavilion that interrupts the hedge at the south end of the avenue.
function lobbyPavilion(kit, m) {
  const site = GATE_SITES.lobby, at = onSite(kit, site), { width, depth } = site;
  const white = surface(material(0xe4ddcf), 'plaster', { gain: 1.9 }), timber = m.accent;
  const inside = pane('lobby', { emissive: 0.45 }, ctx => {
    const back = ctx.createLinearGradient(0, 0, 0, 256);
    for (const [stop, color] of [[0, '#f3ddb0'], [0.7, '#c99f66'], [0.72, '#8a6238'], [1, '#6d4a2a']]) back.addColorStop(stop, color);
    ctx.fillStyle = back; ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#7b5b3c'; ctx.fillRect(22, 84, 74, 8); ctx.fillRect(22, 122, 74, 8);
    ['#a84a3c', '#3c6b7d', '#d3b15d', '#58784a', '#7a4f72'].forEach((color, i) => { ctx.fillStyle = color; ctx.fillRect(28 + i * 11, 58 + i % 2 * 5, 8, 26 - i % 2 * 5); ctx.fillRect(40 + i * 10, 98, 7, 24); });
    ctx.fillStyle = '#4f7f80'; ctx.fillRect(120, 150, 110, 34); ctx.fillRect(112, 168, 126, 28);
    ctx.fillStyle = '#4d7a3e';
    for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.ellipse(60 + Math.sin(i * 2) * 14, 158 - i * 4, 7, 22, i - 3, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#a8603a'; ctx.fillRect(48, 176, 26, 28);
    ctx.fillStyle = '#fff4d2'; ctx.beginPath(); ctx.arc(176, 48, 18, 0, 7); ctx.fill();
  });
  at.box(0, 0.06, FRONT - depth / 2 + 0.1, width + 0.3, 0.12, depth + 0.2, m.edge);
  at.box(0, 1.75, FRONT - depth / 2, width, 3.3, depth, white);
  at.solid(0, FRONT - depth / 2, width, depth);
  doorway(at, timber, m.wood);
  for (const side of [-1, 1]) {
    const x = side * 2.62;
    at.box(x, 1.62, FRONT + 0.02, 2.2, 2.3, 0.05, inside);
    windowFrame(at, x, 1.62, FRONT + 0.06, 2.2, 2.3, m.metal, 3);
    at.box(x, 0.34, FRONT + 0.08, 2.4, 0.06, 0.24, timber);
    // Upright louvres at the ends.
    for (let i = 0; i < 3; i++) at.box(side * (3.83 + i * 0.07), 1.7, FRONT + 0.06 + i * 0.01, 0.04, 3, 0.12, timber);
    at.box(side * 1.5, 2.2, FRONT + 0.2, 0.12, 0.34, 0.12, m.glow);
  }
  // A thin roof with a timber soffit.
  at.box(0, 3.42, FRONT - depth / 2 + 0.35, width + 1, 0.06, depth + 1.1, timber);
  at.box(0, 3.54, FRONT - depth / 2 + 0.35, width + 1.2, 0.18, depth + 1.3, m.metal);
  at.box(0, 3.68, FRONT - depth / 2, width * 0.7, 0.12, depth * 0.7, white);
}

// The AI test room: a white laboratory with a lit server hall and a small robot at the door.
function laboratory(kit, m) {
  const site = GATE_SITES['ai-test'], at = onSite(kit, site), { width, depth } = site;
  const shell = surface(material(0xe3e9eb, { roughness: 0.5 }), 'panel', { gain: 2.3 });
  const trim = surface(material(0x58676f, { roughness: 0.5 }), 'steel');
  const cyan = material(0x5fe3ee, { emissive: 0x22d3ee, emissiveIntensity: 0.9 });
  const dark = material(0x18242b, { roughness: 0.3 });
  const servers = pane('servers', { emissive: 0.75 }, (ctx, random) => {
    ctx.fillStyle = '#0c1a22'; ctx.fillRect(0, 0, 256, 256);
    for (let rack = 0; rack < 5; rack++) {
      const x = 6 + rack * 50;
      ctx.fillStyle = '#1c3038'; ctx.fillRect(x, 26, 44, 214);
      for (let unit = 0; unit < 17; unit++) {
        const y = 32 + unit * 12;
        ctx.fillStyle = unit % 5 === 4 ? '#2c4852' : '#13232b'; ctx.fillRect(x + 3, y, 38, 9);
        for (let i = 0; i < 5; i++) if (random() > 0.35) {
          ctx.fillStyle = ['#5ff0e0', '#4fc3ff', '#9dffb0', '#ffc65c'][Math.floor(random() ** 2 * 4)];
          ctx.fillRect(x + 6 + i * 7, y + 3, 4, 3);
        }
      }
    }
    ctx.fillStyle = '#b9f4ff'; ctx.fillRect(0, 6, 256, 7);
    ctx.fillStyle = '#22d3ee22'; ctx.fillRect(0, 0, 256, 256);
  });
  const middle = FRONT - depth / 2;
  at.box(0, 0.09, middle, width + 0.24, 0.18, depth + 0.24, trim);
  at.box(0, 1.78, middle, width, 3.3, depth, shell);
  at.solid(0, middle, width + 0.24, depth);
  doorway(at, shell, dark, { half: 1, jamb: 0.3, reach: 0.55 });
  // A band of light follows the edge of the doorway.
  for (const side of [-1, 1]) at.box(side * 1.02, 1.45, FRONT + 0.56, 0.035, 2.9, 0.03, cyan);
  at.box(0, 2.92, FRONT + 0.56, 2.07, 0.035, 0.03, cyan);
  for (const side of [-1, 1]) {
    const x = side * 2.35;
    at.box(x, 1.7, FRONT + 0.015, 1.65, 1.9, 0.05, servers);
    windowFrame(at, x, 1.7, FRONT + 0.05, 1.65, 1.9, trim, 2);
    // Side windows with the same hall behind them.
    at.box(side * (width / 2 + 0.01), 1.7, middle, 0.05, 1.5, 2.8, servers);
    for (const y of [0.93, 2.47]) at.box(side * (width / 2 + 0.03), y, middle, 0.09, 0.07, 2.9, trim);
    for (const z of [-1.45, 0, 1.45]) at.box(side * (width / 2 + 0.03), 1.7, middle + z, 0.09, 1.6, 0.07, trim);
  }
  at.box(0, 3.32, middle, width + 0.03, 0.05, depth + 0.03, cyan);
  at.box(0, 3.47, middle + 0.1, width + 0.5, 0.2, depth + 0.6, shell);
  // Plant on the roof: cooling units, a louvred core, a dish and an aerial.
  at.box(0.4, 4.1, middle - 0.5, 2.8, 1.1, 2.2, shell);
  for (let i = 0; i < 5; i++) at.box(0.4, 3.8 + i * 0.16, middle + 0.62, 2.3, 0.05, 0.06, trim);
  at.box(0.4, 4.69, middle - 0.5, 3, 0.08, 2.4, trim);
  for (const x of [-2.3, 2.6]) {
    at.box(x, 3.87, middle - 0.8, 0.95, 0.6, 0.95, trim);
    at.tube(x, 4.19, middle - 0.8, 0.36, 0.06, dark);
    for (let i = 0; i < 3; i++) at.box(x, 4.225, middle - 0.8, 0.66, 0.02, 0.09, shell, [0, i * Math.PI / 3, 0]);
  }
  at.tube(-1.75, 4.1, middle + 1.1, 0.06, 1.1, trim);
  at.mesh(kit.geometry('dish', () => new THREE.LatheGeometry([[0, 0], [0.3, 0.05], [0.55, 0.17], [0.72, 0.34], [0.70, 0.36], [0.52, 0.2], [0, 0.04]].map(([r, y]) => new THREE.Vector2(r, y)), 24)),
    shell, -1.75, 4.65, middle + 1.16, [0.9, 0, 0.25]);
  at.tube(-1.83, 4.86, middle + 1.4, 0.02, 0.5, trim, [0.9, 0, 0.25], 6);
  at.tube(1.35, 5.5, middle - 1.1, 0.025, 1.6, trim, null, 8);
  for (const y of [5.4, 5.75, 6.05]) at.box(1.35, y, middle - 1.1, 0.5 - (y - 5.4) * 0.35, 0.02, 0.02, trim);
  at.mesh(kit.ico(0.06, 1), cyan, 1.35, 6.33, middle - 1.1);
  // The robot that greets visitors.
  const rx = 2.15, rz = 0.95;
  at.tube(rx, 0.06, rz, 0.42, 0.12, trim, null, 24);
  at.mesh(kit.geometry('robot', () => new THREE.LatheGeometry([[0, 0], [0.2, 0], [0.27, 0.08], [0.29, 0.3], [0.23, 0.5], [0.1, 0.57], [0, 0.57]].map(([r, y]) => new THREE.Vector2(r, y)), 24)), shell, rx, 0.14, rz);
  at.mesh(new THREE.SphereGeometry(0.25, 24, 16), shell, rx, 0.92, rz).scale.set(1.12, 0.86, 1);
  at.mesh(new THREE.SphereGeometry(0.235, 24, 16), dark, rx, 0.92, rz + 0.045).scale.set(0.98, 0.66, 0.95);
  for (const side of [-1, 1]) {
    at.mesh(kit.ico(0.034, 2), cyan, rx + side * 0.085, 0.935, rz + 0.252).scale.z = 0.45;
    at.tube(rx + side * 0.285, 0.92, rz, 0.07, 0.05, trim, [0, 0, Math.PI / 2], 16);
    at.mesh(new THREE.CapsuleGeometry(0.055, 0.22, 6, 12), shell, rx + side * 0.34, side > 0 ? 0.66 : 0.42, rz + 0.02, [0, 0, side > 0 ? -2.5 : -0.25]);
  }
  at.tube(rx, 0.46, rz + 0.282, 0.06, 0.02, cyan, [Math.PI / 2, 0, 0], 20);
  at.tube(rx, 1.2, rz, 0.012, 0.16, trim, null, 6);
  at.mesh(kit.ico(0.035, 1), cyan, rx, 1.3, rz);
  at.round(rx, rz, 0.42, { height: 1.15 });
}

// Teeth of a gear as one flat extruded shape.
function gearGeometry(radius, teeth, thickness) {
  const shape = new THREE.Shape(), steps = teeth * 4;
  for (let i = 0; i < steps; i++) {
    const r = i % 4 < 2 ? radius : radius * 0.83, angle = (i + (i % 4 === 0 ? 0.25 : i % 4 === 1 ? -0.25 : 0)) / steps * Math.PI * 2;
    shape[i ? 'lineTo' : 'moveTo'](Math.cos(angle) * r, Math.sin(angle) * r);
  }
  for (const [x, y, r] of [[0, 0, 0.16], ...Array.from({ length: 5 }, (_, i) => [Math.cos(i * 1.2566) * 0.5, Math.sin(i * 1.2566) * 0.5, 0.17])]) {
    const hole = new THREE.Path();
    hole.absarc(x * radius, y * radius, r * radius, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  return new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 10 });
}
// Fambia Factory: brick walls, a saw-tooth roof, chimneys, pipework and a conveyor.
function factory(kit, m) {
  const site = GATE_SITES['fambia-factory'], at = onSite(kit, site), { width, depth } = site;
  const brick = masonryMaterial('brick', 0xa2705a), trim = masonryMaterial('stone', 0xb6a78e);
  const steel = surface(material(0x5d6a6e, { roughness: 0.5, metalness: 0.3 }), 'steel'), dark = surface(material(0x2d3335), 'steel');
  const copper = surface(material(0xb5733f, { roughness: 0.45, metalness: 0.4 }), 'steel');
  const furnace = pane('furnace', { emissive: 0.8 }, (ctx, random) => {
    const back = ctx.createRadialGradient(128, 190, 10, 128, 170, 190);
    for (const [stop, color] of [[0, '#fff0b0'], [0.25, '#ffb041'], [0.6, '#c95a1c'], [1, '#4a1d10']]) back.addColorStop(stop, color);
    ctx.fillStyle = back; ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#2a150e';
    ctx.fillRect(30, 130, 60, 126); ctx.fillRect(44, 70, 16, 70); ctx.fillRect(150, 160, 84, 96); ctx.fillRect(176, 96, 12, 70);
    for (let i = 0; i < 26; i++) { ctx.fillStyle = '#ffe9a3'; ctx.fillRect(random() * 256, random() * 180, 2, 2); }
  });
  const hazard = material(0xffffff, { map: proceduralTexture({ key: 'garden:hazard', size: 128, fill: '#e2a91f', paint(ctx) {
    ctx.fillStyle = '#24272a';
    for (let i = -1; i < 3; i++) { ctx.beginPath(); ctx.moveTo(i * 64, 128); ctx.lineTo(i * 64 + 32, 128); ctx.lineTo(i * 64 + 160, 0); ctx.lineTo(i * 64 + 128, 0); ctx.fill(); }
  } }) });
  const middle = FRONT - depth / 2, wall = 3.6;
  at.box(0, 0.16, middle, width + 0.2, 0.32, depth + 0.2, trim);
  at.box(0, wall / 2, middle, width, wall, depth, brick);
  at.solid(0, middle, width + 0.2, depth);
  at.box(0, wall, middle, width + 0.2, 0.16, depth + 0.2, trim);
  for (const x of [-3.88, -1.62, 1.62, 3.88]) at.box(x, wall / 2, FRONT + 0.06, 0.26, wall, 0.16, brick);
  doorway(at, steel, dark, { half: 1, jamb: 0.28, reach: 0.5 });
  for (const side of [-1, 1]) at.box(side * 1.14, 0.62, FRONT + 0.515, 0.27, 1.2, 0.03, hazard);
  at.box(0, 3.09, FRONT + 0.575, 2.5, 0.24, 0.03, hazard);
  for (const side of [-1, 1]) {
    at.box(side * 2.75, 2.1, FRONT + 0.015, 1.6, 1.6, 0.05, furnace);
    windowFrame(at, side * 2.75, 2.1, FRONT + 0.05, 1.6, 1.6, dark, 4, 4);
    at.box(side * 2.75, 1.22, FRONT + 0.08, 1.8, 0.12, 0.26, trim);
    at.box(side * 2.75, 3.02, FRONT + 0.06, 1.8, 0.2, 0.14, trim);
  }
  // Saw-tooth roof: glass on the steep faces, sheet metal on the slopes.
  const tooth = width / 3, rise = 1.25;
  const prism = kit.geometry('sawtooth', () => {
    const shape = new THREE.Shape([[0, 0], [tooth, 0], [0, rise]].map(p => new THREE.Vector2(...p)));
    return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  });
  const slope = Math.atan2(rise, tooth), slant = Math.hypot(rise, tooth);
  for (let i = 0; i < 3; i++) {
    const x = -width / 2 + i * tooth;
    at.mesh(prism, brick, x, wall + 0.08, middle - depth / 2);
    at.box(x + tooth / 2 + 0.04, wall + 0.13 + rise / 2, middle, slant + 0.12, 0.08, depth + 0.3, steel, [0, 0, -slope]);
    for (let k = 0; k < 9; k++) at.box(x + tooth / 2 + 0.04, wall + 0.185 + rise / 2, middle - depth / 2 + 0.05 + k * depth / 8.2, slant + 0.12, 0.04, 0.05, steel, [0, 0, -slope]);
    at.box(x - 0.01, wall + 0.1 + rise / 2, middle, 0.05, rise - 0.2, depth - 0.5, furnace);
    for (let k = 0; k < 6; k++) at.box(x - 0.04, wall + 0.1 + rise / 2, middle - depth / 2 + 0.25 + k * (depth - 0.5) / 5, 0.05, rise - 0.15, 0.06, dark);
  }
  // Two banded chimneys.
  for (const [x, z, height, r] of [[-2.9, middle - 1.2, 4.2, 0.36], [-1.9, middle - 1.6, 3.3, 0.28]]) {
    at.mesh(kit.cylinder(r * 0.82, r * 1.08, height, 20), brick, x, wall + height / 2, z);
    for (const t of [0.35, 0.68, 0.97]) at.tube(x, wall + height * t, z, r * (1.1 - t * 0.2), 0.12, t > 0.9 ? trim : dark, null, 20);
  }
  // A tank on legs, and the pipes that join it to the wall.
  const tx = 3.05, tz = 0.55;
  for (const a of [-1, 1]) for (const b of [-1, 1]) at.box(tx + a * 0.36, 0.3, tz + b * 0.36, 0.08, 0.6, 0.08, dark);
  at.tube(tx, 1.25, tz, 0.55, 1.3, copper, null, 24);
  at.mesh(new THREE.SphereGeometry(0.55, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), copper, tx, 1.9, tz).scale.y = 0.45;
  for (const y of [0.68, 1.25, 1.82]) at.tube(tx, y, tz, 0.57, 0.05, dark, null, 24);
  at.tube(tx, 2.5, tz, 0.07, 0.8, copper);
  at.tube(tx, 2.9, (tz + FRONT) / 2, 0.07, tz - FRONT + 0.14, copper, [Math.PI / 2, 0, 0]);
  at.mesh(new THREE.TorusGeometry(0.12, 0.02, 8, 18), material(0xb03a2c), tx, 2.45, tz + 0.12);
  at.tube(tx, 1.4, tz + 0.56, 0.12, 0.05, m.trimLight, [Math.PI / 2, 0, 0], 20);
  at.round(tx, tz, 0.57, { height: 2.1 });
  // Meshed gears on the wall over the left window.
  const gears = kit.geometry('gear', () => gearGeometry(1, 14, 0.12));
  for (const [x, y, r, turn, mat] of [[-3.1, 3.05, 0.52, 0, copper], [-2.31, 3.42, 0.34, 0.21, steel]]) at.mesh(gears, mat, x, y, FRONT + 0.16, [0, 0, turn]).scale.set(r, r, 1);
  // A conveyor brings crates out beside the door.
  const cx = -2.75, run = 1.9, belt = 0.62;
  at.box(cx, belt, FRONT + run / 2, 0.72, 0.07, run, dark);
  for (const side of [-1, 1]) {
    at.box(cx + side * 0.4, belt, FRONT + run / 2, 0.07, 0.16, run, steel);
    for (const z of [0.45, 1.65]) at.box(cx + side * 0.38, belt / 2, FRONT + z, 0.07, belt, 0.07, steel);
  }
  for (let i = 0; i < 8; i++) at.tube(cx, belt + 0.03, FRONT + 0.15 + i * 0.235, 0.035, 0.7, m.trimLight, [0, 0, Math.PI / 2], 10);
  at.solid(cx, FRONT + run / 2, 0.87, run, { topY: 0.72 });
  for (const [z, size, turn] of [[0.55, 0.42, 0.1], [1.35, 0.36, -0.2]]) {
    at.box(cx, belt + 0.07 + size / 2, FRONT + z, size, size, size, m.accent, [0, turn, 0]);
    for (const y of [0.1, 0.9]) at.box(cx, belt + 0.07 + size * y, FRONT + z, size + 0.03, 0.05, size + 0.03, m.wood, [0, turn, 0]);
  }
}

// The clubroom: a prefabricated hut with a workbench at the window and an aerial on the roof.
function clubHut(kit, m) {
  const site = GATE_SITES.clubroom, at = onSite(kit, site), { width, depth } = site;
  const panel = surface(material(0xe0d8c3), 'steel', { gain: 2 }), frame = surface(material(0x8f9aa0, { roughness: 0.4, metalness: 0.4 }), 'steel');
  const roof = surface(material(0x4d6f87), 'steel'), dark = surface(material(0x343b40), 'steel');
  const bench = pane('workbench', { emissive: 0.45 }, ctx => {
    ctx.fillStyle = '#d9d3bd'; ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#9c8a68'; ctx.fillRect(0, 176, 256, 14); ctx.fillRect(16, 70, 224, 7);
    ctx.fillStyle = '#2c3a40'; ctx.fillRect(30, 108, 88, 68);
    ctx.fillStyle = '#123f35'; ctx.fillRect(38, 115, 54, 44);
    ctx.strokeStyle = '#6dffb5'; ctx.lineWidth = 3; ctx.beginPath();
    for (let x = 38; x <= 92; x += 2) ctx[x === 38 ? 'moveTo' : 'lineTo'](x, 137 + Math.sin(x / 4) * 13);
    ctx.stroke();
    ctx.fillStyle = '#d7dad8'; for (const y of [119, 133, 147]) { ctx.beginPath(); ctx.arc(105, y, 5, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#39454c'; ctx.fillRect(146, 116, 76, 50); ctx.fillStyle = '#7fb2d1'; ctx.fillRect(151, 121, 66, 40); ctx.fillStyle = '#39454c'; ctx.fillRect(178, 166, 12, 10);
    ['#b5503f', '#3d7186', '#d8a53d', '#5c8050', '#6a5a84', '#b5503f', '#3f5a66'].forEach((color, i) => { ctx.fillStyle = color; ctx.fillRect(26 + i * 17, 36 + i % 3 * 5, 13, 34 - i % 3 * 5); });
    ctx.fillStyle = '#70767a'; ctx.fillRect(170, 40, 52, 30); ctx.fillStyle = '#ffd36a'; ctx.fillRect(178, 48, 22, 10);
    ctx.fillStyle = '#f7f3e2'; ctx.fillRect(0, 0, 256, 12);
  });
  const middle = FRONT - depth / 2, height = 2.95;
  for (const side of [-1, 1]) for (const z of [-1, 1]) at.box(side * (width / 2 - 0.2), 0.08, middle + z * (depth / 2 - 0.2), 0.3, 0.16, 0.3, m.edge);
  at.box(0, 0.16 + (height - 0.16) / 2, middle, width, height - 0.16, depth, panel);
  at.solid(0, middle, width, depth);
  // Steel posts divide the wall panels.
  for (const x of [-width / 2, -1.32, 1.32, width / 2]) for (const z of [FRONT, FRONT - depth]) at.box(x, height / 2 + 0.06, z, 0.09, height - 0.12, 0.09, frame);
  for (const side of [-1, 1]) for (let i = 1; i < 4; i++) at.box(side * width / 2, height / 2 + 0.06, FRONT - depth * i / 4, 0.05, height - 0.12, 0.06, frame);
  for (const y of [0.2, height - 0.05]) at.box(0, y, middle, width + 0.06, 0.12, depth + 0.06, frame);
  doorway(at, frame, dark, { half: 0.98, jamb: 0.14, reach: 0.4, top: 2.85 });
  for (const side of [-1, 1]) {
    at.box(side * 1.76, 1.72, FRONT + 0.015, 0.72, 1.1, 0.04, bench);
    windowFrame(at, side * 1.76, 1.72, FRONT + 0.04, 0.72, 1.1, frame, 2);
    at.box(side * (width / 2 + 0.01), 1.72, middle + 0.2, 0.04, 1, 1.4, bench);
    for (const y of [1.2, 2.24]) at.box(side * (width / 2 + 0.03), y, middle + 0.2, 0.07, 0.06, 1.5, frame);
    for (const z of [-0.72, 0, 0.72]) at.box(side * (width / 2 + 0.03), 1.72, middle + 0.2 + z, 0.07, 1.04, 0.05, frame);
  }
  // A shallow ribbed roof that falls to the back.
  const pitch = -0.07;
  at.box(0, height + 0.2, middle + 0.12, width + 0.5, 0.08, depth + 0.9, roof, [pitch, 0, 0]);
  for (let i = 0; i <= 12; i++) at.box(-width / 2 - 0.2 + i * (width + 0.4) / 12, height + 0.26, middle + 0.12, 0.05, 0.05, depth + 0.9, roof, [pitch, 0, 0]);
  at.box(0, height + 0.15, FRONT + 0.4, width + 0.5, 0.16, 0.05, frame);
  at.tube(-1.55, 3.95, middle - 0.5, 0.03, 1.7, frame, null, 10);
  at.box(-1.55, 4.65, middle - 0.5, 0.03, 0.03, 1.5, frame);
  for (let i = 0; i < 6; i++) at.box(-1.55, 4.65, middle - 1.2 + i * 0.28, 0.95 - i * 0.08, 0.018, 0.018, frame);
  // An air-conditioner's outdoor unit and the shelf of parts beside the door.
  at.box(-1.78, 0.42, FRONT + 0.26, 0.74, 0.56, 0.3, panel);
  at.tube(-1.88, 0.42, FRONT + 0.42, 0.2, 0.02, dark, [Math.PI / 2, 0, 0], 24);
  for (let i = 0; i < 3; i++) at.box(-1.88, 0.42, FRONT + 0.435, 0.38, 0.014, 0.012, frame, [0, 0, i * Math.PI / 3]);
  at.solid(-1.78, FRONT + 0.26, 0.74, 0.3, { height: 0.7 });
  for (const [x, y, w, h, mat] of [[1.62, 0.2, 0.46, 0.34, m.accent], [1.98, 0.17, 0.3, 0.28, roof], [1.66, 0.49, 0.36, 0.24, m.cushion]]) at.box(x, y + 0.03, FRONT + 0.28, w, h, 0.36, mat);
  at.solid(1.76, FRONT + 0.28, 0.76, 0.36, { height: 0.62 });
}

export function destinations(kit, m) {
  lobbyPavilion(kit, m);
  laboratory(kit, m);
  factory(kit, m);
  clubHut(kit, m);
}
