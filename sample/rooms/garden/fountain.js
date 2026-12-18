import * as THREE from 'three';

export function createFountainJets(group, { x, z, count = 96, size = .035, color = 0xb9e4f2, height = 1.32, spread = 1.18, radius = .12, arc = 2.6, fall = height - .39, speed = .9 }) {
  const material = new THREE.MeshPhysicalMaterial({
    color, roughness: .24, metalness: 0, clearcoat: .25, clearcoatRoughness: .18,
    transparent: true, opacity: .48, depthWrite: false
  });
  let elapsed = 0;
  const jetMeshes = [];
  const jets = new THREE.Group();
  group.add(jets);
  const position = (angle, phase, target) => {
    const r = radius + phase * spread;
    const sway = Math.sin(elapsed * 5 - phase * 9 + angle * 2) * .025 * Math.sin(Math.PI * phase);
    return target.set(x + Math.cos(angle) * r - Math.sin(angle) * sway,
      height + arc * phase * (1 - phase) - fall * phase,
      z + Math.sin(angle) * r + Math.cos(angle) * sway);
  };
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    const points = Array.from({ length: 9 }, (_, j) => position(angle, j / 8 * .38, new THREE.Vector3()));
    const curve = new THREE.CatmullRomCurve3(points);
    const jet = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, size * .29, 6, false), material);
    jets.add(jet);
    const attribute = jet.geometry.attributes.position;
    attribute.setUsage(THREE.DynamicDrawUsage);
    jetMeshes.push({ jet, angle, original: attribute.array.slice() });
  }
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
    angle: (i % 8) * Math.PI / 4 + (random() - .5) * .065,
    offset: random(), rate: .85 + random() * .3, scale: .35 + random() * .65
  }));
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
    if (activeCount > 8) {
      for (const { jet, angle, original } of jetMeshes) {
        const attribute = jet.geometry.attributes.position;
        for (let i = 0; i < attribute.count; i++) {
          const phase = Math.floor(i / 7) / 12 * .38;
          const sway = Math.sin(elapsed * 5 - phase * 9 + angle * 2) * .025 * Math.sin(Math.PI * phase);
          const initial = Math.sin(-phase * 9 + angle * 2) * .025 * Math.sin(Math.PI * phase);
          attribute.setXYZ(i, original[i * 3] - Math.sin(angle) * (sway - initial),
            original[i * 3 + 1], original[i * 3 + 2] + Math.cos(angle) * (sway - initial));
        }
        attribute.needsUpdate = true;
      }
    }
    drops.count = Math.max(1, activeCount);
    for (let i = 0; i < drops.count; i++) {
      const p = particles[i];
      const phase = .30 + .70 * ((elapsed * speed * p.rate + p.offset) % 1);
      position(p.angle, phase, transform.position);
      tangent.set(Math.cos(p.angle) * spread, arc * (1 - 2 * phase) - fall, Math.sin(p.angle) * spread).normalize();
      transform.quaternion.setFromUnitVectors(up, tangent);
      transform.scale.set(p.scale * .45, p.scale * 1.15, p.scale * .45);
      transform.updateMatrix();
      drops.setMatrixAt(i, transform.matrix);
    }
    drops.instanceMatrix.needsUpdate = true;
  };
}
