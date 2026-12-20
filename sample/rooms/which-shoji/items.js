// The things a visitor carries in the ryokan. The same models are placed in the rooms and drawn in the HUD.
import * as THREE from 'three';
import { keyModel, glowStickModel } from '../night-hotel/items.js';

const matte = (color, options) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...options });

// A brocade pouch tied with a cord, narrower at the shoulders.
export function charmModel() {
  const model = new THREE.Group();
  const cloth = matte(0x8f2f2a), gold = matte(0xd0a452, { roughness: 0.5, metalness: 0.35 }), cord = matte(0xefe3c8);
  const outline = new THREE.Shape();
  outline.moveTo(-0.1, -0.14); outline.lineTo(0.1, -0.14); outline.lineTo(0.1, 0.07);
  outline.lineTo(0.065, 0.13); outline.lineTo(-0.065, 0.13); outline.lineTo(-0.1, 0.07); outline.closePath();
  const pouch = new THREE.Mesh(new THREE.ExtrudeGeometry(outline, { depth: 0.03, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.012, bevelSegments: 2 }), cloth);
  pouch.position.z = -0.015;
  model.add(pouch);
  const add = (geometry, material, x, y, z, turn = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.rotation.z = turn;
    model.add(mesh);
  };
  // A plain strip where the name is woven, and bands of gold thread.
  add(new THREE.BoxGeometry(0.066, 0.15, 0.006), cord, 0, -0.035, 0.029);
  for (const y of [-0.005, -0.035, -0.065]) add(new THREE.BoxGeometry(0.034, 0.009, 0.004), cloth, 0, y, 0.033);
  for (const y of [-0.125, 0.062]) add(new THREE.BoxGeometry(0.19, 0.009, 0.006), gold, 0, y, 0.028);
  for (const side of [-1, 1]) {
    add(new THREE.TorusGeometry(0.026, 0.0065, 8, 18), cord, side * 0.028, 0.105, 0.032, side * 0.5);
    add(new THREE.CylinderGeometry(0.006, 0.008, 0.07, 8), cord, side * 0.022, 0.055, 0.034, side * 0.22);
  }
  add(new THREE.TorusGeometry(0.05, 0.0065, 8, 24, Math.PI), cord, 0, 0.13, 0);
  return model;
}

// A bundle of dried leaves tied with paper string.
export function herbModel() {
  const model = new THREE.Group();
  const leaf = [matte(0x55703f), matte(0x6f8548)], stem = matte(0x7d6a45), string = matte(0xe4d8ba);
  for (let i = 0; i < 9; i++) {
    const lean = (i - 4) * 0.13, turn = i * 2.4;
    const twig = new THREE.Group();
    twig.rotation.set(Math.sin(turn) * 0.16, 0, -lean);
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.006, 0.3, 6), stem);
    stalk.position.y = 0.05;
    twig.add(stalk);
    for (let j = 0; j < 4; j++) {
      const blade = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 6), leaf[(i + j) % 2]);
      blade.scale.set(0.42, 1.15, 0.16);
      blade.position.set((j % 2 ? 1 : -1) * 0.02, 0.09 + j * 0.035, 0);
      blade.rotation.set(0, turn, (j % 2 ? -1 : 1) * 0.6);
      twig.add(blade);
    }
    model.add(twig);
  }
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.009, 8, 20), string);
  band.rotation.x = Math.PI / 2;
  model.add(band);
  return model;
}

// A narrow strip of washi with an original red stamped pattern.
export function talismanModel() {
  const model = new THREE.Group(), paper = matte(0xdccda9), ink = matte(0x562921), stamp = matte(0x9d3f32);
  function mark(material, x, y, w, h, turn = 0) {
    const block = new THREE.Mesh(new THREE.BoxGeometry(w, h, .002), material);
    block.position.set(x, y, .006); block.rotation.z = turn; model.add(block);
  }
  model.add(new THREE.Mesh(new THREE.BoxGeometry(.13, .32, .010), paper));
  mark(stamp, 0, .105, .055, .045);
  mark(ink, 0, -.005, .012, .125);
  for (const y of [.052, .012, -.035]) mark(ink, 0, y, .074, .009, y < 0 ? -.25 : .18);
  for (const side of [-1, 1]) mark(ink, side * .027, -.090, .010, .055, -side * .35);
  return model;
}

// A small portable paper lantern with bamboo ribs and loop handle.
export function lanternModel() {
  const model = new THREE.Group(), paper = matte(0xe8c990), wood = matte(0x553b27);
  const body = new THREE.Mesh(new THREE.SphereGeometry(.14, 20, 12), paper);
  body.scale.y = 1.15; model.add(body);
  for (const y of [-.12, -.075, -.025, .025, .075, .12]) {
    const radius = .14 * Math.sqrt(1 - (y / .161) ** 2);
    const rib = new THREE.Mesh(new THREE.TorusGeometry(radius, .0035, 5, 24), wood);
    rib.rotation.x = Math.PI / 2; rib.position.y = y; model.add(rib);
  }
  for (const y of [-.15, .15]) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(.065, .065, .025, 16), wood);
    cap.position.y = y; model.add(cap);
  }
  const handle = new THREE.Mesh(new THREE.TorusGeometry(.067, .008, 8, 18, Math.PI), wood);
  handle.position.y = .16; model.add(handle);
  return model;
}

export const SHOJI_ITEMS = [['key', keyModel], ['charm', charmModel], ['herb', herbModel], ['talisman', talismanModel], ['lantern', lanternModel], ['glowstick', glowStickModel]];
