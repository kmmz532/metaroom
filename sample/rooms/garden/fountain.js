import * as THREE from 'three';

export function createFountainJets(group, { x, z, count = 96, size = .035, color = 0xb9e4f2, height = 1.32, spread = 1.18, radius = .12, arc = 2.6, fall = .96, speed = .9 }) {
  const drops = new THREE.InstancedMesh(new THREE.SphereGeometry(size, 5, 4), new THREE.MeshBasicMaterial({ color }), count);
  drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  drops.frustumCulled = false;
  group.add(drops);
  const transform = new THREE.Object3D();
  let elapsed = 0;
  return function update(dt) {
    elapsed += Math.min(dt, .1);
    for (let i = 0; i < count; i++) {
      const angle = (i % 8) * Math.PI / 4;
      const phase = (elapsed * speed + Math.floor(i / 8) / Math.ceil(count / 8)) % 1;
      const r = radius + phase * spread;
      transform.position.set(x + Math.cos(angle) * r, height + arc * phase * (1 - phase) - fall * phase, z + Math.sin(angle) * r);
      transform.updateMatrix();
      drops.setMatrixAt(i, transform.matrix);
    }
    drops.instanceMatrix.needsUpdate = true;
  };
}
