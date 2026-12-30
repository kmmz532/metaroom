import * as THREE from 'three';
import { roomPoint } from './layout.js';

export function installRainChain({ group, hooks, isNearby, x, z }) {
  // Room L: a small recirculating rain-chain display, local to each visitor.
  // Transparent meshes stay outside live batching; no lights or colliders are needed.
  const rainDrops = [];
  const dropGeometry = new THREE.SphereGeometry(0.018, 8, 6);
  const dropMaterial = new THREE.MeshBasicMaterial({ color: 0xa9e5ef, transparent: true, opacity: 0.8 });
  const rippleGeometry = new THREE.RingGeometry(0.8, 1, 24);
  for (const side of [-1, 1]) {
    const point = roomPoint('L', side * 4.55, -5.55);
    const drop = new THREE.Mesh(dropGeometry, dropMaterial);
    drop.scale.y = 2.2;
    drop.position.set(x + point.x, 3.57, z + point.z);
    group.add(drop);
    const ripple = new THREE.Mesh(rippleGeometry, new THREE.MeshBasicMaterial({
      color: 0xc0edf0, transparent: true, opacity: 0, depthWrite: false
    }));
    ripple.rotation.x = -Math.PI / 2;
    ripple.position.set(drop.position.x, 2.766, drop.position.z);
    ripple.scale.setScalar(0.02);
    group.add(ripple);
    rainDrops.push({ drop, ripple, phase: side === 1 ? 0.65 : 0 });
  }
  hooks.on('frame', dt => {
    for (const entry of rainDrops) {
      entry.phase = (entry.phase + Math.min(0.1, Math.max(0, dt))) % 1.3;
      const fall = Math.min(1, entry.phase / 0.55);
      entry.drop.visible = entry.phase < 0.55;
      entry.drop.position.y = 3.57 - 0.79 * fall * fall;
      const rippleAge = Math.max(0, (entry.phase - 0.55) / 0.75);
      entry.ripple.scale.setScalar(0.02 + 0.09 * rippleAge);
      entry.ripple.material.opacity = entry.phase >= 0.55 ? 0.75 * (1 - rippleAge) : 0;
    }
  }, { active: () => group.visible && rainDrops.some(({ drop }) => isNearby(drop.position, 10)) });
  }
