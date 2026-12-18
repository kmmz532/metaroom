import * as THREE from 'three';

export function createFountainJets(group, { x, z, count = 96, size = .035, color = 0xb9e4f2, height = 1.32, spread = 1.18, radius = .12, arc = 2.6, fall = .96, speed = .9 }) {
  const drops = new THREE.InstancedMesh(new THREE.SphereGeometry(size, 5, 4), new THREE.MeshBasicMaterial({ color }), count);
  drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  drops.frustumCulled = false;
  group.add(drops);
  const transform = new THREE.Object3D();
  let elapsed = 0;
  const center = new THREE.Vector3(x, 0, z);
  const world = new THREE.Vector3();
  const eye = new THREE.Vector3();
  let activeCount = count;
  drops.onBeforeRender = (_renderer, _scene, camera) => {
    world.copy(center); group.localToWorld(world); camera.getWorldPosition(eye);
    const distance = world.distanceTo(eye);
    activeCount = distance > 40 ? 8 : distance > 22 ? Math.ceil(count / 4) : distance > 12 ? Math.ceil(count / 2) : count;
  };
  return function update(dt) {
    elapsed += Math.min(dt, .1);
    drops.count = Math.max(1, activeCount);
    for (let i = 0; i < drops.count; i++) {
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
