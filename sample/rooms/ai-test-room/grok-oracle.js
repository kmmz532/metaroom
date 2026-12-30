import * as THREE from 'three';
import { roomPoint } from './layout.js';

export function installGrokOracle({
  x, z, group, box, material, exhibit, hooks, text, nameplate, colliders, isNearby
}) {
  const { x: ox, z: oz } = roomPoint('C', 4.0, 3.5);
  box(ox, 0.4, oz, 0.7, 0.8, 0.7, material(0x0f172a));

  const orb = new THREE.Mesh(
    new THREE.SphereGeometry(0.42, 32, 24),
    new THREE.MeshStandardMaterial({
      color: 0x4fc3f7,
      emissive: 0x1e3a5f,
      emissiveIntensity: 0.7,
      metalness: 0.4,
      roughness: 0.15
    })
  );
  orb.position.set(x + ox, 1.4, z + oz);
  group.add(orb);

  let index = 0;
  let pulse = 0;
  const colors = [0x4fc3f7, 0x66bb6a, 0xffca28, 0xab47bc];

  const updateOrb = () => {
    const c = colors[index % colors.length];
    orb.material.color.setHex(c);
    orb.material.emissive.setHex(c);
  };

  exhibit('ai-test-grok-oracle', () => ({
    target: { x: x + ox, z: z + oz },
    reach: 1.6,
    name: text('grokOracle.name') || 'Grok 4.7 Oracle',
    verb: text('grokOracle.consult') || 'Consult',
    run: () => {
      index = (index + 1) % 4;
      updateOrb();
    }
  }));

  hooks.on('frame', dt => {
    if (!group.visible || !isNearby(orb.position, 14)) return;
    pulse += dt;
    const s = 1 + Math.sin(pulse * 1.8) * 0.06;
    orb.scale.setScalar(s);
    orb.rotation.y += dt * 0.25;
  }, { active: () => group.visible && isNearby(orb.position, 14) });

  nameplate(ox, 0.9, oz + 0.5, 0, 'Grok 4.7 \u4f5c');

  colliders.push({
    minX: x + ox - 0.35, maxX: x + ox + 0.35,
    minZ: z + oz - 0.35, maxZ: z + oz + 0.35,
    topY: 0.8
  });
}
