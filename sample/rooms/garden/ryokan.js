import * as THREE from 'three';
import { RYOKAN_SITE } from './ryokan-site.js';
import { makeSign } from '../which-shoji/materials.js';

// A separate traditional inn to the right of the hotel. The entrance is
// in front of the solid façade and uses the sample's normal portal action.
export function createRyokanExterior(kit) {
  const { x, z, width, depth } = RYOKAN_SITE;
  const front = z + depth / 2;
  const material = (color, options = {}) => new THREE.MeshStandardMaterial({ color, roughness: .84, ...options });
  const wood = material(0x65402a), charcoal = material(0x343637);
  const plaster = material(0xd1c7b0), stone = material(0x77746a);
  const paper = material(0xe6d4a9, { emissive: 0xb67c38, emissiveIntensity: .13 });
  const b = (dx, y, dz, w, h, d, mat) => kit.box(x + dx, y, z + dz, w, h, d, mat);
  b(0, .20, 0, width + .2, .4, depth + .2, stone);
  b(0, 1.94, 0, width, 3.4, depth, plaster);
  kit.solid(x, z, width + .2, depth + .2);
  // Continuous exposed columns, rails and latticed windows facing the garden.
  for (let i = 0; i <= 7; i++) b(-width / 2 + .1 + i * (width - .2) / 7, 1.93, depth / 2 + .04, .15, 3.4, .2, wood);
  for (const y of [.45, 1.1, 3.33]) b(0, y, depth / 2 + .07, width, .16, .2, wood);
  for (const dx of [-5.6, -3.6, 3.6, 5.6]) {
    b(dx, 2.1, depth / 2 + .105, 1.68, 1.72, .08, paper);
    for (let i = -2; i <= 2; i++) b(dx + i * .35, 2.1, depth / 2 + .17, .055, 1.75, .08, wood);
    for (let i = -2; i <= 2; i++) b(dx, 2.1 + i * .36, depth / 2 + .17, 1.7, .055, .08, wood);
  }
  // Tiled gable: the two long roof slopes meet at a ridge and project past the walls.
  const slope = .37;
  const span = depth / 2 + .95;
  const length = span / Math.cos(slope);
  const ridge = 3.75 + Math.tan(slope) * span;
  for (const side of [-1, 1]) {
    const roof = b(0, ridge - Math.tan(slope) * span / 2, side * span / 2, width + 1.55, .20, length, charcoal);
    roof.rotation.x = side * slope;
    for (let i = -7; i <= 7; i++) {
      const seam = b(i * 1.02, roof.position.y + .125, side * span / 2, .065, .055, length, charcoal);
      seam.rotation.x = side * slope;
    }
  }
  b(0, ridge + .13, 0, width + 1.5, .19, .35, charcoal);
  // Genkan entrance canopy and twin paper lanterns, with a broad stone approach.
  b(0, .07, depth / 2 + .95, 5.7, .14, 1.7, stone);
  for (const dx of [-2.12, 2.12]) {
    b(dx, 1.39, depth / 2 + 1.5, .18, 2.72, .18, wood);
    kit.solid(x + dx, front + 1.5, .22, .22);
    b(dx * .86, 2.15, depth / 2 + 1.3, .27, .54, .26, paper);
    b(dx * .86, 2.44, depth / 2 + 1.3, .32, .07, .32, charcoal);
    b(dx * .86, 1.86, depth / 2 + 1.3, .32, .07, .32, charcoal);
  }
  const canopy = b(0, 2.93, depth / 2 + .95, 5.6, .2, 2.5, charcoal);
  canopy.rotation.x = .12;
  b(0, 1.22, depth / 2 + .18, 2.30, 2.38, .16, paper);
  for (let i = -3; i <= 3; i++) b(i * .32, 1.22, depth / 2 + .29, .065, 2.38, .07, wood);
  for (let i = 1; i <= 4; i++) b(0, i * .47, depth / 2 + .29, 2.30, .055, .07, wood);
  kit.mesh(new THREE.PlaneGeometry(3.8, .60), makeSign('WHICH SHOJI', {
    width: 1024, height: 192, background: '#362a22', color: '#eee2c5'
  }), x, 3.42, front + .38);
  return () => {
    const lights = [-1, 1].map(side => {
      const light = new THREE.PointLight(0xffc580, 0, 7, 2);
      light.position.set(x + side * 1.8, 2.2, front + 1.15);
      kit.group.add(light);
      return light;
    });
    return night => { for (const light of lights) light.intensity = night * 7; paper.emissiveIntensity = .13 + night * .65; };
  };
}
