import * as THREE from 'three';
import { createFountainJets } from './fountain.js';

// createWater({ radius }) supplies the basin surface (the water plugin); omitted in tests.
export function createFountainEffects(group, fountainX, fountainZ, createWater) {
  const updateJets = createFountainJets(group, { x: fountainX, z: fountainZ });
  const transform = new THREE.Object3D();
  const ripples = [];
  const surface = createWater?.({ radius: 1.45 });
  if (surface) {
    surface.position.set(fountainX, 0.39, fountainZ);
    group.add(surface);
  }
  const splashCount = 48;
  let activeSplashes = splashCount;
  const splashes = new THREE.InstancedMesh(new THREE.SphereGeometry(0.018, 5, 4), new THREE.MeshPhysicalMaterial({ color: 0xd9f3ff, roughness: .15, clearcoat: 1, transparent: true, opacity: 0.65, depthWrite: false }), splashCount);
  splashes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  splashes.frustumCulled = false;
  group.add(splashes);
  const mistCanvas = document.createElement('canvas');
  mistCanvas.width = mistCanvas.height = 64;
  const mistContext = mistCanvas.getContext('2d', { willReadFrequently: true });
  const gradient = mistContext.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,0.6)');
  gradient.addColorStop(.45, 'rgba(255,255,255,0.22)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  mistContext.fillStyle = gradient;
  mistContext.fillRect(0, 0, 64, 64);
  const mistMap = new THREE.CanvasTexture(mistCanvas);
  const mistPositions = new Float32Array(64 * 3);
  const mistGeometry = new THREE.BufferGeometry();
  mistGeometry.setAttribute('position', new THREE.BufferAttribute(mistPositions, 3).setUsage(THREE.DynamicDrawUsage));
  const mist = new THREE.Points(mistGeometry, new THREE.PointsMaterial({
    map: mistMap, color: 0xe8f3f5, size: .12, transparent: true, opacity: .22, depthWrite: false
  }));
  mist.frustumCulled = false;
  group.add(mist);
  const fountainWorld = new THREE.Vector3();
  const cameraWorld = new THREE.Vector3();
  let mistCount = 64;
  splashes.onBeforeRender = (_renderer, _scene, camera) => {
    fountainWorld.set(fountainX, 0, fountainZ);
    group.localToWorld(fountainWorld);
    camera.getWorldPosition(cameraWorld);
    const distance = fountainWorld.distanceTo(cameraWorld);
    activeSplashes = distance > 40 ? 8 : distance > 22 ? 16 : distance > 12 ? 32 : splashCount;
    mistCount = distance > 22 ? 0 : distance > 12 ? 24 : 64;
  };
  for (let i = 0; i < 8; i++) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.94, 1, 32),
      new THREE.MeshBasicMaterial({ color: 0xc5e9f4, transparent: true, opacity: 0.3, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    const angle = i * Math.PI / 4;
    ring.position.set(fountainX + Math.cos(angle) * 1.3, 0.394 + i * 0.0002, fountainZ + Math.sin(angle) * 1.3);
    group.add(ring);
    ripples.push(ring);
  }
  let elapsed = 0;
  return function update(dt) {
    elapsed += Math.min(dt, .1);
    updateJets(dt);
    splashes.count = activeSplashes;
    for (let i = 0; i < activeSplashes; i++) {
      const phase = (elapsed * 2.1 + i / splashCount) % 1;
      const jetAngle = (i % 8) * Math.PI / 4;
      const angle = i * 2.399963;
      const distance = phase * (0.045 + (i % 5) * 0.018);
      transform.position.set(
        fountainX + Math.cos(jetAngle) * 1.3 + Math.cos(angle) * distance,
        0.394 + (0.32 + (i % 7) * 0.07) * phase * (1 - phase),
        fountainZ + Math.sin(jetAngle) * 1.3 + Math.sin(angle) * distance
      );
      transform.scale.setScalar(1 - phase * 0.8);
      transform.updateMatrix();
      splashes.setMatrixAt(i, transform.matrix);
    }
    transform.scale.setScalar(1);
    splashes.instanceMatrix.needsUpdate = true;
    mistGeometry.setDrawRange(0, mistCount);
    for (let i = 0; i < mistCount; i++) {
      const phase = (elapsed * (.65 + (i % 5) * .09) + i * .618034) % 1;
      const jetAngle = (i % 8) * Math.PI / 4;
      const angle = i * 2.399963;
      const drift = phase * .14;
      mistPositions[i * 3] = fountainX + Math.cos(jetAngle) * 1.3 + Math.cos(angle) * drift;
      mistPositions[i * 3 + 1] = .4 + phase * .25;
      mistPositions[i * 3 + 2] = fountainZ + Math.sin(jetAngle) * 1.3 + Math.sin(angle) * drift;
    }
    mistGeometry.attributes.position.needsUpdate = true;
    for (let i = 0; i < ripples.length; i++) {
      const phase = (elapsed * 0.8 + i / ripples.length) % 1;
      ripples[i].scale.setScalar(0.025 + phase * 0.11);
      ripples[i].material.opacity = (1 - phase) * 0.22;
    }
  };
}
