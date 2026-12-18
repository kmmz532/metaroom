import * as THREE from 'three';

export function createFountainJets(group, { x, z, count = 96, size = .035, color = 0xb9e4f2, height = 1.32, spread = 1.18, radius = .12, arc = 2.6, fall = .96, speed = .9 }) {
  const material = new THREE.MeshPhysicalMaterial({
    color, roughness: .12, metalness: .05, clearcoat: 1, clearcoatRoughness: .08,
    transparent: true, opacity: .68, depthWrite: false
  });
  const jets = new THREE.Group();
  group.add(jets);
  const position = (angle, phase, target) => {
    const r = radius + phase * spread;
    return target.set(x + Math.cos(angle) * r, height + arc * phase * (1 - phase) - fall * phase, z + Math.sin(angle) * r);
  };
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    const points = Array.from({ length: 9 }, (_, j) => position(angle, j / 8 * .58, new THREE.Vector3()));
    const curve = new THREE.CatmullRomCurve3(points);
    jets.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, size * .46, 6, false), material));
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
      const p = particles[i];
      const phase = .48 + .52 * ((elapsed * speed * p.rate + p.offset) % 1);
      position(p.angle, phase, transform.position);
      tangent.set(Math.cos(p.angle) * spread, arc * (1 - 2 * phase) - fall, Math.sin(p.angle) * spread).normalize();
      transform.quaternion.setFromUnitVectors(up, tangent);
      transform.scale.set(p.scale * .65, p.scale * 1.8, p.scale * .65);
      transform.updateMatrix();
      drops.setMatrixAt(i, transform.matrix);
    }
    drops.instanceMatrix.needsUpdate = true;
  };
}
