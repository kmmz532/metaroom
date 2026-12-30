import * as THREE from 'three';
import { roomPoint } from './layout.js';

export function installGrokOracle({
  x, z, group, box, material, exhibit, hooks, text, nameplate, colliders, isNearby
}) {
  const { x: ox, z: oz } = roomPoint('C', 4.0, 3.5);
  box(ox, 0.35, oz, 1.6, 0.7, 0.8, material(0x0f172a));

  const colors = [0x4fc3f7, 0x66bb6a, 0xffca28];
  const orbs = [];
  const phases = [0, 1.2, 2.4];
  const speeds = [1.1, 0.85, 1.3];
  let level = 0;
  let synced = false;
  let syncTime = 0;

  for (let i = 0; i < 3; i++) {
    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 24, 18),
      new THREE.MeshStandardMaterial({
        color: colors[i],
        emissive: colors[i],
        emissiveIntensity: 0.4,
        metalness: 0.3,
        roughness: 0.2
      })
    );
    const dx = (i - 1) * 0.55;
    orb.position.set(x + ox + dx, 1.35, z + oz);
    group.add(orb);
    orbs.push(orb);
  }

  const checkSync = () => {
    const diffs = [];
    for (let i = 0; i < 3; i++) {
      const a = (phases[i] % (Math.PI * 2));
      const b = (phases[(i + 1) % 3] % (Math.PI * 2));
      diffs.push(Math.min(Math.abs(a - b), Math.PI * 2 - Math.abs(a - b)));
    }
    return diffs.every(d => d < 0.35);
  };

  const advanceLevel = () => {
    level++;
    speeds[0] = 1.0 + level * 0.15;
    speeds[1] = 0.75 + level * 0.1;
    speeds[2] = 1.25 + level * 0.12;
    phases[0] = Math.random() * Math.PI * 2;
    phases[1] = Math.random() * Math.PI * 2;
    phases[2] = Math.random() * Math.PI * 2;
    synced = false;
  };

  exhibit('ai-test-grok-oracle', () => ({
    target: { x: x + ox, z: z + oz },
    reach: 1.8,
    name: text('grokOracle.name') || 'Grok Phase Sync',
    verb: text('grokOracle.nudge') || 'Nudge',
    run: () => {
      // Nudge the middle orb's phase
      phases[1] += 0.55;
      if (checkSync()) {
        synced = true;
        syncTime = 0;
        setTimeout(() => advanceLevel(), 1800);
      }
    }
  }));

  hooks.on('frame', dt => {
    if (!group.visible || !isNearby(orbs[1].position, 14)) return;
    for (let i = 0; i < 3; i++) {
      phases[i] += dt * speeds[i];
      const bright = 0.3 + Math.pow(Math.sin(phases[i]) * 0.5 + 0.5, 1.6) * 0.9;
      orbs[i].material.emissiveIntensity = bright;
      const s = 1 + Math.sin(phases[i]) * 0.08;
      orbs[i].scale.setScalar(synced ? 1.15 : s);
    }
    if (synced) {
      syncTime += dt;
      const flash = 0.6 + Math.sin(syncTime * 8) * 0.4;
      for (const orb of orbs) orb.material.emissiveIntensity = flash;
    }
  }, { active: () => group.visible && isNearby(orbs[1].position, 14) });

  nameplate(ox, 0.85, oz + 0.55, 0, 'Grok 4.7 \u4f5c');

  colliders.push({
    minX: x + ox - 0.8, maxX: x + ox + 0.8,
    minZ: z + oz - 0.4, maxZ: z + oz + 0.4,
    topY: 0.7
  });
}
