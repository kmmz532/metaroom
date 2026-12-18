import * as THREE from 'three';
import { cushionGeometry, turnedGeometry } from 'metaroom/shapes.js';

// Cord sewn around the edge of a cushion lying in the XZ plane.
function pipingGeometry(width, depth, corner) {
  const points = [];
  for (const [sx, sz, start] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) {
    for (let i = 0; i <= 4; i++) {
      const angle = (start + i / 4) * Math.PI / 2;
      points.push(new THREE.Vector3(sx * (width / 2 - corner) + Math.cos(angle) * corner, 0, sz * (depth / 2 - corner) + Math.sin(angle) * corner));
    }
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true, 'centripetal'), 72, 0.007, 5, true);
}

const SEAT = { width: 0.98, height: 0.17, depth: 0.64 };
const BACK = { width: 0.97, height: 0.44, depth: 0.15 };
const SEAT_Y = 0.44;

// A timber-framed garden sofa along X for three sitters who face faceYaw (0 or PI).
export function sofa(kit, m, x, z, { faceYaw = 0 } = {}) {
  const behind = -Math.cos(faceYaw);
  const length = 3.36, depth = 0.8, half = length / 2;
  const at = across => z + behind * across;
  const place = (along, y, across, w, h, d, mat) => kit.box(x + along, y, at(across), w, h, d, mat);
  const leg = kit.geometry('sofa-leg', () => turnedGeometry([[0, 0], [0.022, 0], [0.026, 0.02], [0.038, 0.13], [0, 0.13]], 12));
  for (const along of [-half + 0.07, 0, half - 0.07]) {
    for (const across of [-0.33, 0.33]) kit.mesh(leg, m.metal, x + along, 0, at(across));
  }
  // The frame: rails around a slatted base.
  for (const across of [-0.37, 0.37]) place(0, 0.185, across, length, 0.11, 0.045, m.wood);
  for (const along of [-half + 0.03, half - 0.03]) place(along, 0.185, 0, 0.06, 0.11, 0.7, m.wood);
  for (let i = 0; i < 5; i++) place(0, 0.235, -0.28 + i * 0.14, length - 0.12, 0.022, 0.1, m.wood);
  // Arms: two posts, upright slats and a broad rest.
  for (const side of [-1, 1]) {
    const along = side * (half - 0.04);
    for (const across of [-0.355, 0.355]) place(along, 0.395, across, 0.07, 0.35, 0.07, m.wood);
    for (let i = 0; i < 5; i++) place(along, 0.395, -0.24 + i * 0.12, 0.025, 0.33, 0.06, m.wood);
    place(along, 0.585, -0.015, 0.13, 0.035, depth + 0.02, m.wood);
    kit.solid(x + along, z, 0.13, depth, { height: 0.6 });
  }
  // The back: posts, rails and a cap, leaning with the cushions.
  for (const along of [-half + 0.09, -0.5, 0.5, half - 0.09]) place(along, 0.53, 0.385, 0.05, 0.62, 0.045, m.wood);
  for (const y of [0.4, 0.56, 0.72]) place(0, y, 0.365, length - 0.16, 0.08, 0.022, m.wood);
  place(0, 0.85, 0.385, length - 0.1, 0.04, 0.085, m.wood);

  const seatPad = kit.geometry('sofa-seat', () => cushionGeometry(SEAT.width, SEAT.height, SEAT.depth, { radius: 0.05, crown: 0.022, segments: 10 }));
  const backPad = kit.geometry('sofa-back', () => cushionGeometry(BACK.width, BACK.height, BACK.depth, { radius: 0.05, crown: 0.035, segments: 10 }));
  const cord = kit.geometry('sofa-cord', () => pipingGeometry(SEAT.width - 0.012, SEAT.depth - 0.012, 0.045));
  const button = kit.geometry('sofa-button', () => new THREE.SphereGeometry(0.016, 10, 6));
  for (const along of [-1.05, 0, 1.05]) {
    const px = x + along * 0.985;
    const seatZ = at(-0.055);
    kit.mesh(seatPad, m.cushion, px, 0.247 + SEAT.height / 2, seatZ);
    for (const y of [0.297, 0.367]) kit.mesh(cord, m.piping, px, y, seatZ);
    const lean = new THREE.Object3D();
    lean.position.set(px, 0.645, at(0.235));
    lean.rotation.x = behind * 0.13;
    lean.updateMatrix();
    const back = kit.mesh(backPad, m.cushion, ...lean.position.toArray());
    back.rotation.copy(lean.rotation);
    for (const dx of [-0.2, 0.2]) {
      const spot = new THREE.Vector3(dx, 0.03, -behind * (BACK.depth / 2 + 0.026)).applyMatrix4(lean.matrix);
      kit.mesh(button, m.piping, ...spot.toArray());
    }
    kit.seat(px, at(-0.1), SEAT_Y, faceYaw, undefined, 'sofa', { frontEdgeDistance: 0.275 });
  }
  // Scatter cushions lean in the corners, clear of the sitters.
  const scatter = kit.geometry('sofa-scatter', () => cushionGeometry(0.38, 0.38, 0.09, { radius: 0.035, crown: 0.045, segments: 10 }));
  for (const side of [-1, 1]) {
    const pillow = kit.mesh(scatter, side < 0 ? m.accentCushion : m.paleCushion, x + side * 1.47, 0.62, at(0.06));
    pillow.rotation.set(behind * 0.24, -behind * side * 0.5, side * 0.06, 'YXZ');
  }
  // The seat and the back fill the space between the arms.
  kit.solid(x, at(-0.06), length - 0.21, 0.68, { topY: SEAT_Y });
  kit.solid(x, at(0.34), length - 0.21, 0.12, { height: 0.87 });
}
