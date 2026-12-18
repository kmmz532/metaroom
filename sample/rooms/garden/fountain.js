import * as THREE from 'three';

export function createFountainJets(group, { x, z, count = 224, size = .032, color = 0xc9efff, height = 1.32, spread = 1.18, radius = .12, arc = 2.6, fall = height - .39, speed = .9 }) {
  const material = new THREE.MeshPhysicalMaterial({
    color, roughness: .12, metalness: 0, clearcoat: .7, clearcoatRoughness: .1,
    transparent: true, opacity: .67, depthWrite: false
  });
  // A continuous TubeGeometry looks like a rigid hose. Render the whole arc
  // as moving, irregular droplets in one instanced draw instead.
  const drops = new THREE.InstancedMesh(new THREE.SphereGeometry(size, 6, 5), material, count);
  drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  drops.frustumCulled = false;
  group.add(drops);
  const transform = new THREE.Object3D();
  const tangent = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let seed = 7281;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const particles = Array.from({ length: count }, (_, i) => ({
    angle: (i % 8) * Math.PI / 4,
    offset: (Math.floor(i / 8) * .618034 + random() * .09) % 1,
    rate: .86 + random() * .28,
    spread: (random() - .5) * .075,
    lift: (random() - .5) * .13,
    scale: .42 + random() * .58
  }));
  const center = new THREE.Vector3(x, 0, z);
  const world = new THREE.Vector3();
  const eye = new THREE.Vector3();
  let elapsed = 0;
  let activeCount = count;
  drops.onBeforeRender = (_renderer, _scene, camera) => {
    world.copy(center); group.localToWorld(world); camera.getWorldPosition(eye);
    const distance = world.distanceTo(eye);
    activeCount = distance > 40 ? 16 : distance > 22 ? Math.ceil(count / 4) : distance > 12 ? Math.ceil(count / 2) : count;
  };
  function update(dt) {
    elapsed += Math.min(dt, .1);
    drops.count = Math.min(count, Math.max(1, activeCount));
    for (let i = 0; i < drops.count; i++) {
      const p = particles[i];
      const phase = (elapsed * speed * p.rate + p.offset) % 1;
      const angle = p.angle + p.spread * phase;
      const r = radius + phase * spread + p.lift * phase * .3;
      const envelope = Math.sin(Math.PI * phase);
      const sway = Math.sin(elapsed * 5 - phase * 9 + p.angle * 2) * .018 * envelope;
      transform.position.set(
        x + Math.cos(angle) * r - Math.sin(angle) * sway,
        height + arc * phase * (1 - phase) - fall * phase + p.lift * envelope,
        z + Math.sin(angle) * r + Math.cos(angle) * sway
      );
      tangent.set(Math.cos(angle) * spread, arc * (1 - 2 * phase) - fall, Math.sin(angle) * spread).normalize();
      transform.quaternion.setFromUnitVectors(up, tangent);
      // Narrow streaks near the nozzle, then increasingly separated round drops.
      const width = p.scale * (.26 + phase * .14);
      const length = p.scale * (.9 - phase * .45);
      transform.scale.set(width, length, width);
      transform.updateMatrix();
      drops.setMatrixAt(i, transform.matrix);
    }
    drops.instanceMatrix.needsUpdate = true;
  }
  update(0);
  return update;
}
