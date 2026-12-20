import * as THREE from 'three';
import { buildLayout, roomPoint } from './layout.js';
import { GATE_SITES, sitePoint } from '../garden/gate-sites.js';
import { GARDEN } from '../garden/layout.js';
import { createResonanceNodes } from './resonance-nodes.js';

export const AI_TEST_AREA = 'ai-test-room';
export const AI_TEST_ORIGIN = { x: 80, z: -40 };
const GATE = GATE_SITES['ai-test'], OUTSIDE = sitePoint(GATE, 0, 1.2);
export const AI_TEST_GATE = { x: GARDEN.x + GATE.x, z: GARDEN.z + GATE.z };
export const AI_TEST_BOUNDS = {
  minX: AI_TEST_ORIGIN.x - 6, maxX: AI_TEST_ORIGIN.x + 18,
  minZ: AI_TEST_ORIGIN.z - 42, maxZ: AI_TEST_ORIGIN.z + 6
};

export function installAiTestRoom(app, gardenGroup, auto = true) {
  const { host, scene, hooks, t } = app;
  const text = (key, values) => t('sample.aiTest.' + key, values);
  // An exhibit the visitor can operate. describe() returns the target, reach, name, verb and run.
  const exhibit = (id, describe) => host.registries.register('interactable', id, {
    action: () => (host.plugins.get('portal')?.area() === AI_TEST_AREA ? describe() : null)
  });
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);
  const { x, z } = AI_TEST_ORIGIN;

  // Logic & Gravity Sandbox: a standalone instrument in the open centre of room G.
  // Keep it inside this room group so it follows the gallery's visibility lifecycle.
  const resonance = createResonanceNodes(THREE, {
    position: { x: x + 9.4, y: 0, z: z - 24 },
    radius: 2.1,
  });
  group.add(resonance.group);
  for (const { index, target } of resonance.getInteractionPoints()) {
    exhibit('ai-test-resonance-node-' + index, () => ({
      target,
      reach: 1.25,
      name: 'Resonance Node ' + (index + 1),
      verb: 'Resonate',
      run: () => resonance.triggerNode(index),
    }));
  }
  hooks.on('frame', dt => {
    if (group.visible) resonance.update(dt);
  });
  const material = color => new THREE.MeshStandardMaterial({ color, roughness: 0.75 });
  const wall = material(0x263746), trim = material(0x8ab8c1);
  const box = (dx, y, dz, w, h, d, mat) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x + dx, y, z + dz);
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const partitions = buildLayout({ x, z, box, material });
  // Painted canvas textures, for exhibits that want gradients and patterns
  // instead of the room's usual flat colours.
  const canvasTexture = (width, height, paint) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    paint(canvas.getContext('2d'), width, height);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
  };
  // A small story corner: visitors turn the pages of a stranded explorer's diary.
  const { x: diaryX, z: diaryZ } = roomPoint('B', -4.5, 0);
  const diaryPages = 3;
  let diaryPage = 0;
  const wood = material(0x79583e);
  // A little wooden nameplate for exhibits Muse built in this room, so
  // visitors can tell whose work they are looking at.
  const nameplate = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 160;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f7ecd2';
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = '#79583e';
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, 496, 144);
    // A tiny globe, after Muse's avatar.
    ctx.strokeStyle = '#1d6f8e';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(82, 80, 46, 0, Math.PI * 2);
    ctx.stroke();
    for (const scale of [0.45, 0.85]) {
      ctx.beginPath();
      ctx.ellipse(82, 80, 46 * scale, 46, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(36, 80);
    ctx.lineTo(128, 80);
    ctx.stroke();
    ctx.fillStyle = '#3d2c1e';
    ctx.textAlign = 'left';
    ctx.font = 'bold 64px sans-serif';
    ctx.fillText('Muse 作', 160, 104);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    const face = new THREE.MeshBasicMaterial({ map: texture });
    return (dx, y, dz, rotationY = 0) => {
      const plaque = new THREE.Group();
      const backing = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.26, 0.04), wood);
      plaque.add(backing);
      const front = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.23), face);
      front.position.z = 0.025;
      plaque.add(front);
      plaque.position.set(x + dx, y, z + dz);
      plaque.rotation.y = rotationY;
      group.add(plaque);
    };
  })();
  box(diaryX, 0.75, diaryZ, 1.5, 0.12, 0.85, wood);
  for (const dx of [-0.58, 0.58]) {
    for (const dz of [-0.3, 0.3]) box(diaryX + dx, 0.35, diaryZ + dz, 0.09, 0.7, 0.09, wood);
  }
  const paper = material(0xf0dfb9);
  box(diaryX, 0.83, diaryZ, 0.55, 0.035, 0.38, paper);
  box(diaryX, 0.855, diaryZ, 0.015, 0.015, 0.38, wood);
  // Illustrations make the current diary page visible even before interacting.
  const diaryIllustrations = Array.from({ length: diaryPages }, (_, page) =>
    canvasTexture(512, 256, (ctx, w, h) => {
      ctx.fillStyle = '#f0dfb9';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#92734c';
      ctx.lineWidth = 3;
      ctx.strokeRect(12, 12, w - 24, h - 24);
      ctx.fillStyle = '#604c35';
      ctx.font = 'bold 30px serif';
      ctx.fillText(String(page + 1).padStart(2, '0'), 28, 48);
      for (let line = 0; line < 7; line++) {
        ctx.fillRect(28, 72 + line * 22, 150 + ((line * 37 + page * 53) % 65), 3);
      }
      ctx.strokeStyle = '#604c35';
      ctx.lineWidth = 5;
      ctx.beginPath();
      if (page === 0) {
        ctx.moveTo(280, 190); ctx.lineTo(350, 75); ctx.lineTo(420, 190);
        ctx.moveTo(350, 75); ctx.lineTo(470, 190);
      } else if (page === 1) {
        ctx.arc(375, 130, 65, 0, Math.PI * 2);
        ctx.moveTo(375, 65); ctx.lineTo(400, 155); ctx.lineTo(375, 195); ctx.lineTo(350, 105); ctx.closePath();
      } else {
        ctx.moveTo(290, 190); ctx.lineTo(290, 95); ctx.lineTo(450, 95); ctx.lineTo(450, 190);
        ctx.moveTo(270, 95); ctx.lineTo(370, 45); ctx.lineTo(470, 95);
        ctx.moveTo(350, 190); ctx.lineTo(350, 135); ctx.lineTo(390, 135); ctx.lineTo(390, 190);
      }
      ctx.stroke();
    }));
  const diaryFace = new THREE.MeshStandardMaterial({ map: diaryIllustrations[0], roughness: 0.95 });
  const diarySpread = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.35), diaryFace);
  diarySpread.rotation.x = -Math.PI / 2;
  diarySpread.position.set(x + diaryX, 0.85, z + diaryZ);
  group.add(diarySpread);
  exhibit('ai-test-explorer-diary', () => ({
    target: { x: x + diaryX + 0.95, z: z + diaryZ }, reach: 0.85,
    name: text('diary.' + (diaryPage + 1)), verb: text('diary.turn'),
    run: () => {
      diaryPage = (diaryPage + 1) % diaryPages;
      diaryFace.map = diaryIllustrations[diaryPage];
    }
  }));
  // A central sculpture leaves the entrance and circulation routes clear.
  box(0, 0.35, 0, 1.4, 0.7, 1.4, wall);
  const sculpture = new THREE.Mesh(new THREE.IcosahedronGeometry(0.65, 0),
    new THREE.MeshStandardMaterial({ color: 0x7dd3fc, metalness: 0.5, roughness: 0.25, emissive: 0x164e63 }));
  sculpture.position.set(x, 1.5, z);
  group.add(sculpture);
  const colliders = [{ minX: x - 0.7, maxX: x + 0.7, minZ: z - 0.7, maxZ: z + 0.7, topY: 0.7 }];
  colliders.push({ minX: x + diaryX - 0.75, maxX: x + diaryX + 0.75,
    minZ: z + diaryZ - 0.425, maxZ: z + diaryZ + 0.425, topY: 0.81 });
  // A small reading lamp makes the diary corner feel like an inhabited place.
  const lampShade = new THREE.MeshStandardMaterial({ color: 0xffd59a, emissive: 0x8b481b, emissiveIntensity: 0.65 });
  box(diaryX - 0.53, 0.84, diaryZ - 0.25, 0.23, 0.06, 0.23, wood);
  box(diaryX - 0.53, 1.04, diaryZ - 0.25, 0.035, 0.36, 0.035, wood);
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.17, 0.18, 16), lampShade);
  shade.position.set(x + diaryX - 0.53, 1.25, z + diaryZ - 0.25);
  group.add(shade);
  const readingLight = new THREE.PointLight(0xffc987, 1.8, 2.5, 2);
  readingLight.position.set(x + diaryX - 0.53, 1.13, z + diaryZ - 0.25);
  group.add(readingLight);
  let readingLampOn = true;
  const lampTarget = { x: x + diaryX, z: z + diaryZ - 1.05 };
  exhibit('ai-test-reading-lamp', () => ({
    target: lampTarget, reach: 0.65,
    name: text('lamp'), verb: text(readingLampOn ? 'lamp.off' : 'lamp.on'),
    run: () => {
      readingLampOn = !readingLampOn;
      readingLight.visible = readingLampOn;
      lampShade.emissiveIntensity = readingLampOn ? 0.65 : 0;
    }
  }));
  // A little indoor nursery: visitors can plant, water and harvest a flower.
  const { x: nurseryX, z: nurseryZ } = roomPoint('B', 4.4, 0);
  const terracotta = material(0xb46a48);
  const soil = material(0x48372b);
  const leaf = material(0x477d39);
  const petal = material(0xf2b65c);
  box(nurseryX, 0.35, nurseryZ, 1.5, 0.7, 1.1, wood);
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.22, 0.38, 16), terracotta);
  pot.position.set(x + nurseryX, 0.89, z + nurseryZ);
  group.add(pot);
  const earth = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.035, 16), soil);
  earth.position.set(x + nurseryX, 1.07, z + nurseryZ);
  group.add(earth);
  const potRim = new THREE.Mesh(new THREE.TorusGeometry(0.305, 0.022, 8, 32), terracotta);
  potRim.rotation.x = -Math.PI / 2;
  potRim.position.set(x + nurseryX, 1.08, z + nurseryZ);
  group.add(potRim);
  const plant = new THREE.Group();
  plant.position.set(x + nurseryX, 1.08, z + nurseryZ);
  group.add(plant);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.65, 8), leaf);
  stem.position.y = 0.325;
  plant.add(stem);
  for (const side of [-1, 1]) {
    const blade = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 8), leaf);
    blade.scale.set(1.3, 0.28, 0.65);
    blade.position.set(side * 0.13, 0.24 + (side + 1) * 0.09, 0);
    blade.rotation.z = side * 0.45;
    plant.add(blade);
  }
  const flower = new THREE.Group();
  flower.position.y = 0.65;
  plant.add(flower);
  for (let i = 0; i < 5; i++) {
    const angle = i * Math.PI * 2 / 5;
    const bloom = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), petal);
    bloom.position.set(Math.cos(angle) * 0.12, 0, Math.sin(angle) * 0.12);
    bloom.scale.y = 0.55;
    flower.add(bloom);
  }
  const center = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), soil);
  flower.add(center);
  let growth = 0, watered = false;
  const plantState = () => (growth === 0 ? 'empty' : growth >= 1 ? 'blooming' : watered ? 'growing' : 'seedling');
  const updatePlant = () => {
    plant.visible = growth > 0;
    plant.scale.setScalar(0.18 + growth * 0.82);
    // The bud opens during the final third of growth, so visitors can
    // see that watering is progressing before the harvest becomes available.
    const bloomProgress = THREE.MathUtils.clamp((growth - 0.65) / 0.35, 0, 1);
    const opening = bloomProgress * bloomProgress * (3 - 2 * bloomProgress);
    flower.visible = bloomProgress > 0;
    flower.scale.set(0.2 + opening * 0.8, 0.65 + opening * 0.35, 0.2 + opening * 0.8);
  };
  updatePlant();
  const nurseryTarget = { x: x + nurseryX - 1.1, z: z + nurseryZ };
  exhibit('ai-test-nursery', () => ({
    target: nurseryTarget, reach: 0.8,
    name: text('nursery', { state: text('nursery.' + plantState()) }),
    verb: text('nursery.' + plantState() + '.verb'),
    run: () => {
      if (growth === 0) growth = 0.05;
      else if (growth >= 1) { growth = 0; watered = false; }
      else watered = true;
      updatePlant();
    }
  }));
  hooks.on('frame', dt => {
    if (!group.visible || !watered || growth >= 1) return;
    growth = Math.min(1, growth + dt / 12);
    updatePlant();
  });
  colliders.push({ minX: x + nurseryX - 0.75, maxX: x + nurseryX + 0.75,
    minZ: z + nurseryZ - 0.55, maxZ: z + nurseryZ + 0.55, topY: 0.7 });
  colliders.push(...partitions);
  // Two wall-side workstations leave the central sculpture and portal aisle free.
  const worktop = material(0x708b9b);
  const frame = material(0x182b38);
  const display = new THREE.MeshBasicMaterial({ color: 0x75d9e8 });
  for (const dx of [-4.6, 4.6]) {
    box(dx, 0.82, -2.8, 1.4, 0.12, 2.4, worktop);
    for (const dz of [-3.8, -1.8]) {
      box(dx, 0.38, dz, 1.2, 0.76, 0.12, frame);
    }
    const side = Math.sign(dx);
    box(dx + side * 0.38, 1.19, -2.8, 0.12, 0.62, 1.1, frame);
    box(dx + side * 0.31, 1.19, -2.8, 0.025, 0.49, 0.95, display);
    colliders.push({
      minX: x + dx - 0.7, maxX: x + dx + 0.7,
      minZ: z - 4, maxZ: z - 1.6, topY: 0.88
    });
  }
  // A passive diffraction wall: overlapping coloured shadows suggest an optical bench.
  // All pieces are fixed against the north wall, outside the circulation area.
  const spectrum = [0x627cff, 0x60caff, 0x6de4b2, 0xf5dc75, 0xf49b69, 0xe47ab8];
  box(0, 1.65, -41.86, 5.2, 2.1, 0.12, frame);
  const diffraction = new THREE.Group();
  diffraction.position.set(x, 1.65, z - 41.77);
  group.add(diffraction);
  const paneGeometry = new THREE.PlaneGeometry(0.72, 1.65);
  for (let i = 0; i < spectrum.length; i++) {
    const pane = new THREE.Mesh(paneGeometry, new THREE.MeshBasicMaterial({
      color: spectrum[i], transparent: true, opacity: 0.65,
      depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending
    }));
    pane.position.set((i - 2.5) * 0.68, 0, i * 0.008);
    pane.rotation.z = (i - 2.5) * 0.13;
    diffraction.add(pane);
  }
  colliders.push({ minX: x - 2.6, maxX: x + 2.6, minZ: z - 42, maxZ: z - 41.7, topY: 2.7 });
  // Visitors can reshape the optical artwork independently of the resonance mode.
  let opticalMode = 0;
  const opticalTarget = { x, z: z - 40.65 };
  exhibit('ai-test-optics', () => ({
    target: opticalTarget, reach: 1.4, name: text('optics', { mode: text('optics.' + (opticalMode + 1)) }), verb: text('optics.verb'),
    run: () => {
      opticalMode = (opticalMode + 1) % 3;
      diffraction.children.forEach((pane, i) => {
        const offset = i - 2.5;
        pane.position.x = offset * [0.68, 0.32, 0.48][opticalMode];
        pane.rotation.z = offset * [0.13, -0.22, 0.36][opticalMode];
      });
    }
  }));
  // A kinetic pendulum exhibit uses a small-angle model, not a physics engine.
  // Its wall-side footprint leaves the central aisle and exit clear.
  const pendulumX = -4.4, pendulumZ = 2.4;
  box(pendulumX, 0.08, pendulumZ, 2.2, 0.16, 0.85, frame);
  box(pendulumX - 0.98, 1.35, pendulumZ, 0.12, 2.5, 0.12, trim);
  box(pendulumX + 0.98, 1.35, pendulumZ, 0.12, 2.5, 0.12, trim);
  box(pendulumX, 2.6, pendulumZ, 2.1, 0.12, 0.12, trim);
  const pendulums = [0.8, 1.2, 1.6].map((length, i) => {
    const pivot = new THREE.Group();
    pivot.position.set(x + pendulumX + (i - 1) * 0.62, 2.54, z + pendulumZ);
    group.add(pivot);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, length, 8), trim);
    rod.position.y = -length / 2;
    pivot.add(rod);
    const bob = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), material(spectrum[i * 2]));
    bob.position.y = -length;
    pivot.add(bob);
    return { pivot, length };
  });
  colliders.push({ minX: x + pendulumX - 1.1, maxX: x + pendulumX + 1.1,
    minZ: z + pendulumZ - 0.65, maxZ: z + pendulumZ + 0.65, topY: 0.16 });
  // Alternate between equal-angle release and a phase-offset choreography.
  // The latter starts each pendulum at a different point in its own cycle.
  let pendulumTime = 0;
  let pendulumRunning = false;
  let pendulumMode = 0;
  const releasePendulums = () => {
    pendulumTime = 0;
    pendulumRunning = true;
    pendulums.forEach(({ pivot }, i) => {
      pivot.rotation.x = 0.28 * Math.cos(pendulumMode * i * Math.PI / 2);
    });
  };
  const modeTarget = { x: x + pendulumX + 1.35, z: z + pendulumZ + 1.4 };
  box(pendulumX + 0.65, 1.15, pendulumZ + 0.42, 0.35, 0.22, 0.08, frame);
  const pendulumLamp = new THREE.MeshBasicMaterial({ color: 0x75d9e8 });
  box(pendulumX + 0.65, 1.15, pendulumZ + 0.48, 0.24, 0.13, 0.04, pendulumLamp);
  exhibit('ai-test-pendulum-phase', () => ({
    target: modeTarget, reach: 0.65,
    name: text('pendulumPhase', { mode: text('pendulumPhase.' + (pendulumMode + 1)) }),
    verb: text('pendulumPhase.verb'),
    run: () => {
      pendulumMode = 1 - pendulumMode;
      pendulumLamp.color.setHex(pendulumMode ? 0xf5bd68 : 0x75d9e8);
      releasePendulums();
    }
  }));
  exhibit('ai-test-pendulums', () => ({
    target: { x: x + pendulumX + 1.35, z: z + pendulumZ },
    reach: 1.2, name: text('pendulums'), verb: text('pendulums.verb'),
    run: releasePendulums
  }));
  hooks.on('frame', dt => {
    if (!group.visible || !pendulumRunning) return;
    pendulumTime += dt;
    const amplitude = 0.28 * Math.exp(-pendulumTime / 18);
    pendulums.forEach(({ pivot, length }, i) => {
      pivot.rotation.x = amplitude * Math.cos(Math.sqrt(9.81 / length) * pendulumTime + pendulumMode * i * Math.PI / 2);
    });
    if (amplitude < 0.005) {
      pendulumRunning = false;
      for (const { pivot } of pendulums) pivot.rotation.x = 0;
    }
  });
  // A wall-mounted standing-wave exhibit compares the first three harmonics.
  const waveX = 4.4, waveZ = 5.78;
  box(waveX, 1.65, waveZ, 2.5, 1.45, 0.12, frame);
  const wavePoints = new Float32Array(65 * 3);
  const waveGeometry = new THREE.BufferGeometry();
  waveGeometry.setAttribute('position', new THREE.BufferAttribute(wavePoints, 3));
  const wave = new THREE.Line(waveGeometry, new THREE.LineBasicMaterial({ color: 0x75d9e8 }));
  wave.position.set(x + waveX, 1.65, z + waveZ - 0.08);
  wave.frustumCulled = false;
  group.add(wave);
  let harmonic = 1, waveTime = 0;
  let wavePaused = false;
  // Fixed nodes remain visible even when the entire string crosses equilibrium.
  const nodeGeometry = new THREE.SphereGeometry(0.035, 12, 8);
  const nodeMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const waveNodes = Array.from({ length: 4 }, () => {
    const marker = new THREE.Mesh(nodeGeometry, nodeMaterial);
    marker.position.z = 0;
    wave.add(marker);
    return marker;
  });
  const updateWaveNodes = () => {
    waveNodes.forEach((marker, i) => {
      marker.visible = i <= harmonic;
      if (marker.visible) marker.position.x = (i / harmonic - 0.5) * 2.2;
    });
  };
  const updateWave = () => {
    for (let i = 0; i <= 64; i++) {
      const u = i / 64;
      wavePoints[i * 3] = (u - 0.5) * 2.2;
      wavePoints[i * 3 + 1] = 0.48 * Math.sin(Math.PI * harmonic * u) * Math.cos(harmonic * waveTime * 2);
    }
    waveGeometry.attributes.position.needsUpdate = true;
  };
  updateWave();
  updateWaveNodes();
  exhibit('ai-test-standing-wave', () => ({
    target: { x: x + waveX, z: z + 4.6 }, reach: 1.2,
    name: text('wave', { harmonic }), verb: text('wave.verb'),
    run: () => {
      harmonic = harmonic % 3 + 1;
      mode = harmonic - 1;
      waveTime = 0;
      updateWave();
      updateWaveNodes();
      applyResonance();
    }
  }));
  // A visible wall-side control makes the observation action discoverable.
  const observationX = waveX - 1.7;
  const observationLamp = new THREE.MeshBasicMaterial({ color: 0x75d9e8 });
  box(observationX, 1.25, waveZ, 0.48, 0.38, 0.12, frame);
  box(observationX, 1.25, waveZ - 0.08, 0.32, 0.22, 0.06, observationLamp);
  for (const offset of [-0.055, 0.055]) {
    box(observationX + offset, 1.25, waveZ - 0.12, 0.045, 0.13, 0.025, frame);
  }
  exhibit('ai-test-wave-observation', () => ({
    target: { x: x + observationX, z: z + 4.6 }, reach: 0.9,
    name: text(wavePaused ? 'waveView.frozen' : 'waveView.running'), verb: text(wavePaused ? 'waveView.resume' : 'waveView.freeze'),
    run: () => {
      wavePaused = !wavePaused;
      observationLamp.color.setHex(wavePaused ? 0xf5bd68 : 0x75d9e8);
    }
  }));
  hooks.on('frame', dt => {
    if (!group.visible || wavePaused) return;
    waveTime = (waveTime + dt) % Math.PI;
    updateWave();
  });
  // A mechanical drawing exhibit traces two perpendicular oscillations.
  // Mounted on the west wall, it does not occupy the walking surface.
  const drawingZ = 0;
  box(-5.84, 1.65, drawingZ, 0.12, 1.8, 2.1, frame);
  const drawingPoints = new Float32Array(257 * 3);
  const drawingGeometry = new THREE.BufferGeometry();
  drawingGeometry.setAttribute('position', new THREE.BufferAttribute(drawingPoints, 3));
  const drawing = new THREE.Line(drawingGeometry, new THREE.LineBasicMaterial({ color: 0xf5dc75 }));
  drawing.position.set(x - 5.75, 1.65, z + drawingZ);
  drawing.frustumCulled = false;
  group.add(drawing);
  const ratios = [[1, 1], [2, 3], [3, 4], [5, 4]];
  let drawingMode = 0, drawingPhase = 0;
  const updateDrawing = () => {
    const [a, b] = ratios[drawingMode];
    for (let i = 0; i <= 256; i++) {
      const angle = i / 256 * Math.PI * 2;
      drawingPoints[i * 3 + 1] = 0.72 * Math.sin(a * angle + drawingPhase);
      drawingPoints[i * 3 + 2] = 0.9 * Math.sin(b * angle);
    }
    drawingGeometry.attributes.position.needsUpdate = true;
  };
  updateDrawing();
  exhibit('ai-test-harmonograph', () => ({
    target: { x: x - 4.65, z: z + drawingZ }, reach: 1.1,
    name: text('harmonograph', { ratio: ratios[drawingMode].join(':') }), verb: text(drawingHeld ? 'harmonograph.phase' : 'harmonograph.ratio'),
    run: () => {
      if (drawingHeld) {
        drawingPhase = (drawingPhase + Math.PI / 8) % (Math.PI * 2);
        updateDrawing();
        return;
      }
      drawingMode = (drawingMode + 1) % ratios.length;
      drawingPhase = 0;
      updateDrawing();
    }
  }));
  hooks.on('frame', dt => {
    if (!group.visible || drawingHeld) return;
    drawingPhase = (drawingPhase + dt * 0.35) % (Math.PI * 2);
    updateDrawing();
  });
  // A moire artwork lets visitors rotate one grating against another.
  // Both layers are mounted on the east wall, clear of the workstations.
  box(5.84, 1.65, 1.2, 0.12, 1.8, 2.1, frame);
  const gratingPoints = [];
  const radius = 0.78;
  for (let i = -19; i <= 19; i++) {
    const u = i * 0.04;
    const v = Math.sqrt(radius * radius - u * u);
    gratingPoints.push(0, -v, u, 0, v, u);
  }
  const gratingGeometry = new THREE.BufferGeometry();
  gratingGeometry.setAttribute('position', new THREE.Float32BufferAttribute(gratingPoints, 3));
  const gratingMaterial = new THREE.LineBasicMaterial({ color: 0x9edce8 });
  const fixedGrating = new THREE.LineSegments(gratingGeometry, gratingMaterial);
  fixedGrating.position.set(x + 5.75, 1.65, z + 1.2);
  group.add(fixedGrating);
  const rotatingGrating = new THREE.LineSegments(gratingGeometry, gratingMaterial);
  rotatingGrating.position.copy(fixedGrating.position);
  rotatingGrating.position.x -= 0.012;
  group.add(rotatingGrating);
  const gratingAngles = [0, 3, 6, 12, 24];
  let gratingMode = 0;
  exhibit('ai-test-moire', () => ({
    target: { x: x + 4.65, z: z + 1.2 }, reach: 1.1,
    name: text('moire', { angle: gratingAngles[gratingMode] }), verb: text('moire.verb'),
    run: () => {
      gratingMode = (gratingMode + 1) % gratingAngles.length;
      rotatingGrating.rotation.x = gratingAngles[gratingMode] * Math.PI / 180;
    }
  }));
  // A magnetic field atlas visualizes the direction of a pair of ideal dipoles.
  // The panel occupies the north-east wall segment beside the spectrum wall.
  const fieldX = 4.15, fieldZ = -5.78;
  box(fieldX, 1.75, fieldZ, 2.3, 1.5, 0.12, frame);
  const fieldPositions = new Float32Array(15 * 9 * 6);
  const fieldGeometry = new THREE.BufferGeometry();
  fieldGeometry.setAttribute('position', new THREE.BufferAttribute(fieldPositions, 3));
  const fieldLines = new THREE.LineSegments(fieldGeometry,
    new THREE.LineBasicMaterial({ color: 0x9edce8 }));
  fieldLines.position.set(x + fieldX, 1.75, z + fieldZ + 0.08);
  fieldLines.frustumCulled = false;
  group.add(fieldLines);
  let fieldReversed = false;
  const updateField = () => {
    let offset = 0;
    for (let row = -4; row <= 4; row++) {
      for (let col = -7; col <= 7; col++) {
        const u = col * 0.14, v = row * 0.14;
        let bx = 0, by = 0;
        for (const side of [-1, 1]) {
          const dx = u - side * 0.42;
          const r2 = dx * dx + v * v + 0.025;
          const strength = side === 1 && fieldReversed ? -1 : 1;
          const scale = strength / Math.pow(r2, 2.5);
          bx += scale * (3 * dx * dx - r2);
          by += scale * 3 * dx * v;
        }
        const length = Math.hypot(bx, by) || 1;
        const du = 0.052 * bx / length, dv = 0.052 * by / length;
        fieldPositions.set([u - du, v - dv, 0, u + du, v + dv, 0], offset);
        offset += 6;
      }
    }
    fieldGeometry.attributes.position.needsUpdate = true;
  };
  updateField();
  exhibit('ai-test-field-atlas', () => ({
    target: { x: x + fieldX, z: z - 4.65 }, reach: 1.1,
    name: text(fieldReversed ? 'field.opposed' : 'field.aligned'),
    verb: text('field.verb'),
    run: () => { fieldReversed = !fieldReversed; updateField(); }
  }));
  // A perspective relief demonstrates how a projection changes with viewing angle.
  // The shallow north-west panel leaves the floor and workstations unchanged.
  const reliefX = -4.15;
  box(reliefX, 1.75, -5.86, 2.3, 1.5, 0.12, frame);
  const relief = new THREE.Group();
  relief.position.set(x + reliefX, 1.75, z - 5.30);
  group.add(relief);
  const reliefGeometry = new THREE.BufferGeometry();
  const reliefPoints = [];
  for (let i = 0; i < 3; i++) {
    const r = 0.22 + i * 0.19;
    const depth = (i - 1) * 0.16;
    for (let j = 0; j < 6; j++) {
      const a = j * Math.PI / 3, b = (j + 1) * Math.PI / 3;
      reliefPoints.push(r * Math.cos(a), r * Math.sin(a), depth,
        r * Math.cos(b), r * Math.sin(b), depth);
      if (i < 2) {
        reliefPoints.push(r * Math.cos(a), r * Math.sin(a), depth,
          (r + 0.19) * Math.cos(a), (r + 0.19) * Math.sin(a), depth + 0.16);
      }
    }
  }
  reliefGeometry.setAttribute('position', new THREE.Float32BufferAttribute(reliefPoints, 3));
  relief.add(new THREE.LineSegments(reliefGeometry, new THREE.LineBasicMaterial({ color: 0xf5dc75 })));
  const reliefAngles = [0, 25, -25];
  let reliefMode = 0;
  exhibit('ai-test-perspective-relief', () => ({
    target: { x: x + reliefX, z: z - 4.65 }, reach: 1.1,
    name: text('relief', { angle: reliefAngles[reliefMode] }), verb: text('relief.verb'),
    run: () => {
      reliefMode = (reliefMode + 1) % reliefAngles.length;
      relief.rotation.y = reliefAngles[reliefMode] * Math.PI / 180;
    }
  }));
  // A phase portrait turns the existing harmonograph into a visitor-controlled
  // drawing: freeze the motion and advance its phase in deliberate steps.
  let drawingHeld = false;
  const phaseControlZ = drawingZ + 1.45;
  const phaseLamp = new THREE.MeshBasicMaterial({ color: 0x75d9e8 });
  box(-5.84, 1.25, phaseControlZ, 0.12, 0.38, 0.48, frame);
  box(-5.75, 1.25, phaseControlZ, 0.06, 0.22, 0.32, phaseLamp);
  exhibit('ai-test-drawing-hold', () => ({
    target: { x: x - 4.65, z: z + phaseControlZ }, reach: 0.65,
    name: text(drawingHeld ? 'drawing.held' : 'drawing.moving'),
    verb: text(drawingHeld ? 'drawing.resume' : 'drawing.hold'),
    run: () => {
      drawingHeld = !drawingHeld;
      phaseLamp.color.setHex(drawingHeld ? 0xf5bd68 : 0x75d9e8);
    }
  }));
  // A discrete-time motion sculpture: equally spaced samples of a rotating
  // wheel can appear to move forwards, stand still, or move backwards.
  // No flashing lights: only the orientation of the sampled wheel changes.
  const aliasX = 17.84, aliasZ = 3.65;
  box(aliasX, 1.65, aliasZ, 0.12, 1.55, 1.55, frame);
  const aliasWheel = new THREE.Group();
  aliasWheel.position.set(x + aliasX - 0.10, 1.65, z + aliasZ);
  group.add(aliasWheel);
  const aliasPoints = [];
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    aliasPoints.push(0, 0.14 * Math.cos(angle), 0.14 * Math.sin(angle),
      0, 0.59 * Math.cos(angle), 0.59 * Math.sin(angle));
  }
  const aliasGeometry = new THREE.BufferGeometry();
  aliasGeometry.setAttribute('position', new THREE.Float32BufferAttribute(aliasPoints, 3));
  aliasWheel.add(new THREE.LineSegments(aliasGeometry,
    new THREE.LineBasicMaterial({ color: 0xf5dc75 })));
  const aliasSteps = [Math.PI / 6, Math.PI / 4, Math.PI / 3];
  // Compare the sampled motion with a continuously rotating reference spoke.
  const aliasReference = new THREE.Group();
  aliasReference.position.copy(aliasWheel.position);
  aliasReference.position.x -= 0.015;
  group.add(aliasReference);
  const referenceGeometry = new THREE.BufferGeometry();
  referenceGeometry.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0.63, 0, 0, 0.71, 0
  ], 3));
  aliasReference.add(new THREE.LineSegments(referenceGeometry,
    new THREE.LineBasicMaterial({ color: 0x75d9e8 })));
  let aliasMode = 0, aliasTime = 0, aliasAngle = 0;
  exhibit('ai-test-motion-aliasing', () => ({
    target: { x: x + 16.65, z: z + aliasZ }, reach: 0.85,
    name: text('wheel', { mode: text('wheel.' + (aliasMode + 1)) }), verb: text('wheel.verb'),
    run: () => {
      aliasMode = (aliasMode + 1) % aliasSteps.length;
      aliasTime = 0;
      aliasAngle = 0;
      aliasWheel.rotation.x = 0;
      aliasReference.rotation.x = 0;
    }
  }));
  hooks.on('frame', dt => {
    if (!group.visible) return;
    aliasReference.rotation.x = (aliasReference.rotation.x + dt * aliasSteps[aliasMode] / 0.18) % (Math.PI * 2);
    aliasTime += dt;
    const steps = Math.floor(aliasTime / 0.18);
    if (!steps) return;
    aliasTime -= steps * 0.18;
    aliasAngle = (aliasAngle + steps * aliasSteps[aliasMode]) % (Math.PI * 2);
    aliasWheel.rotation.x = aliasAngle;
  });
  // A cellular automaton tapestry grows a pattern from a single seed.
  // The south-west wall is clear of the entrance and central circulation.
  const tapestryX = -4.35, tapestryZ = 5.78;
  box(tapestryX, 1.65, tapestryZ, 2.5, 1.5, 0.12, frame);
  const tapestryRules = [30, 90, 110];
  let tapestryMode = 0;
  const tapestryWidth = 31, tapestryHeight = 15, cell = 0.073;
  const tapestryPoints = new Float32Array(tapestryWidth * tapestryHeight * 6);
  const tapestryGeometry = new THREE.BufferGeometry();
  tapestryGeometry.setAttribute('position', new THREE.BufferAttribute(tapestryPoints, 3));
  const tapestry = new THREE.LineSegments(tapestryGeometry,
    new THREE.LineBasicMaterial({ color: 0x9edce8 }));
  tapestry.position.set(x + tapestryX, 1.65, z + tapestryZ - 0.08);
  tapestry.frustumCulled = false;
  group.add(tapestry);
  const updateTapestry = () => {
    let row = new Uint8Array(tapestryWidth);
    row[Math.floor(tapestryWidth / 2)] = 1;
    let count = 0;
    for (let j = 0; j < tapestryHeight; j++) {
      for (let i = 0; i < tapestryWidth; i++) {
        if (!row[i]) continue;
        const u = (i - (tapestryWidth - 1) / 2) * cell;
        const v = ((tapestryHeight - 1) / 2 - j) * cell;
        tapestryPoints.set([u - cell * 0.38, v, 0, u + cell * 0.38, v, 0], count * 6);
        count++;
      }
      const next = new Uint8Array(tapestryWidth);
      for (let i = 0; i < tapestryWidth; i++) {
        const neighborhood = ((row[i - 1] || 0) << 2) | (row[i] << 1) | (row[i + 1] || 0);
        next[i] = (tapestryRules[tapestryMode] >> neighborhood) & 1;
      }
      row = next;
    }
    tapestryGeometry.setDrawRange(0, count * 2);
    tapestryGeometry.attributes.position.needsUpdate = true;
  };
  updateTapestry();
  exhibit('ai-test-cellular-tapestry', () => ({
    target: { x: x + tapestryX, z: z + 4.65 }, reach: 1.0,
    name: text('tapestry', { rule: tapestryRules[tapestryMode] }),
    verb: text('tapestry.verb'),
    run: () => {
      tapestryMode = (tapestryMode + 1) % tapestryRules.length;
      updateTapestry();
    }
  }));
  // A visitor can tune the sculpture's orbit without a score or a goal.
  const orbit = new THREE.Group();
  orbit.position.copy(sculpture.position);
  group.add(orbit);
  const ringMaterial = new THREE.MeshBasicMaterial({ color: 0x75d9e8 });
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.9 + i * 0.14, 0.018, 8, 48), ringMaterial);
    ring.rotation.set(i * Math.PI / 3, i * Math.PI / 4, 0);
    orbit.add(ring);
  }
  const modes = [0x75d9e8, 0xf5bd68, 0xc4a5ff];
  let mode = 0;
  // The sculpture and standing wave share a resonance setting: the harmonic
  // determines the orbit speed and the sculpture's colour identifies the mode.
  const applyResonance = () => {
    const color = modes[mode];
    ringMaterial.color.setHex(color);
    display.color.setHex(color);
    sculpture.material.color.setHex(color);
    wave.material.color.setHex(color);
  };
  const target = { x, z: z + 1.15 };
  exhibit('ai-test-resonance', () => ({
    target, reach: 1.5, name: text('resonance', { harmonic }), verb: text('resonance.verb'),
    run: () => {
      mode = (mode + 1) % modes.length;
      harmonic = mode + 1;
      waveTime = 0;
      updateWave();
      updateWaveNodes();
      applyResonance();
    }
  }));
  applyResonance();
  hooks.on('frame', dt => {
    if (!group.visible) return;
    orbit.rotation.y += dt * (0.25 + mode * 0.35);
    orbit.rotation.x += dt * 0.12;
  });
  // H: a visitor-composed mosaic, tucked into the north-east corner.
  // Keep both central doorways and their approach paths clear.
  const mosaic = roomPoint('H', 3.4, -3.4);
  const mosaicColors = [0x34465b, 0xf4bd68, 0x70d6c5, 0xc3a6ed];
  const mosaicTiles = [];
  const mosaicStates = Array(9).fill(0);
  box(mosaic.x, 0.36, mosaic.z, 2.4, 0.72, 2.4, wood);
  colliders.push({ minX: x + mosaic.x - 1.2, maxX: x + mosaic.x + 1.2,
    minZ: z + mosaic.z - 1.2, maxZ: z + mosaic.z + 1.2, topY: 0.8 });
  for (let i = 0; i < 9; i++) {
    const dx = (i % 3 - 1) * 0.7, dz = (Math.floor(i / 3) - 1) * 0.7;
    mosaicTiles.push(box(mosaic.x + dx, 0.76, mosaic.z + dz, 0.64, 0.08, 0.64,
      material(mosaicColors[0])));
  }
  let mosaicCursor = 0;
  const cursor = new THREE.Mesh(new THREE.BoxGeometry(0.67, 0.025, 0.67),
    new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true }));
  group.add(cursor);
  const moveMosaicCursor = () => {
    cursor.position.copy(mosaicTiles[mosaicCursor].position);
    cursor.position.y = 0.82;
  };
  moveMosaicCursor();
  for (const [id, offset, verb, run] of [
    ['paint', -0.65, 'mosaic.paint', () => {
      const i = mosaicCursor;
      mosaicStates[i] = (mosaicStates[i] + 1) % mosaicColors.length;
      mosaicTiles[i].material.color.setHex(mosaicColors[mosaicStates[i]]);
    }],
    ['next', 0.65, 'mosaic.next', () => {
      mosaicCursor = (mosaicCursor + 1) % mosaicTiles.length;
      moveMosaicCursor();
    }]
  ]) {
    box(mosaic.x + offset, 0.79, mosaic.z + 1.02, 0.24, 0.14, 0.24,
      material(id === 'paint' ? 0xf4bd68 : 0x70d6c5));
    exhibit('ai-test-mosaic-' + id, () => ({
      target: { x: x + mosaic.x + offset, z: z + mosaic.z + 1.65 },
      reach: 0.6, name: text('mosaic', { tile: mosaicCursor + 1 }), verb: text(verb), run
    }));
  }
  // G: a small indoor stone garden. The rake cycles parallel, crosswise and fan patterns.
  {
    const garden = roomPoint('G', 3.5, -3.5);
    const sand = material(0xcbb99a);
    const stone = material(0x666b70);
    const groove = material(0x9c896d);
    box(garden.x, 0.15, garden.z, 3, 0.3, 3, wood);
    box(garden.x, 0.32, garden.z, 2.8, 0.04, 2.8, sand);
    colliders.push({ minX: x + garden.x - 1.5, maxX: x + garden.x + 1.5,
      minZ: z + garden.z - 1.5, maxZ: z + garden.z + 1.5, topY: 0.34 });
    const patterns = new THREE.Group();
    patterns.position.set(x + garden.x, 0.35, z + garden.z);
    group.add(patterns);
    for (let i = -5; i <= 5; i++) {
      const line = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.012, 0.025), groove);
      line.position.z = i * 0.23;
      patterns.add(line);
    }
    for (const [dx, dz, scale] of [[-0.65, -0.5, 0.35], [0.5, 0.45, 0.24], [0.7, -0.65, 0.18]]) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(scale, 0), stone);
      rock.scale.y = 0.65;
      rock.position.set(x + garden.x + dx, 0.34 + scale * 0.35, z + garden.z + dz);
      group.add(rock);
    }
    let direction = 0;
    exhibit('ai-test-stone-garden', () => ({
      target: { x: x + garden.x, z: z + garden.z + 1.9 }, reach: 0.75,
      name: text('stoneGarden'), verb: text('stoneGarden.verb'),
      run: () => {
        direction = (direction + 1) % 3;
        patterns.rotation.y = direction === 1 ? Math.PI / 2 : 0;
        patterns.children.forEach((line, i) => {
          line.rotation.y = direction === 2 ? (i - 5) * 0.045 : 0;
          line.scale.x = direction === 2 ? 0.86 : 1;
        });
      }
    }));
  }
  // F: a small memory game on a tabletop, away from both door axes.
  {
    const table = roomPoint('F', 3.5, -3.5);
    box(table.x, 0.36, table.z, 2.6, 0.72, 1.4, wood);
    colliders.push({ minX: x + table.x - 1.3, maxX: x + table.x + 1.3,
      minZ: z + table.z - 0.7, maxZ: z + table.z + 0.7, topY: 0.8 });
    const colors = [0xe8a65b, 0x6ac5bb, 0xb49ce8];
    const tiles = colors.map((color, i) => box(table.x + (i - 1) * 0.75,
      0.79, table.z, 0.58, 0.14, 0.58, material(color)));
    // Distinct raised shapes identify the three buttons without colour vision.
    const symbolMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const memorySymbols = tiles.map((tile, i) => {
      const symbol = new THREE.Mesh(new THREE.RingGeometry(0.085, 0.12, [3, 4, 32][i]), symbolMaterial);
      symbol.rotation.x = -Math.PI / 2;
      symbol.position.copy(tile.position);
      symbol.position.y += 0.075;
      group.add(symbol);
      return symbol;
    });
    const indicator = box(table.x, 0.8, table.z - 0.53, 1.8, 0.12, 0.15, material(0x718096));
    let sequence = [], entered = 0, elapsed = 0, phase = 'idle';
    const maxSequence = 12;
    // Physical progress markers remain readable without relying on tile colours.
    const markers = Array.from({ length: maxSequence }, (_, i) =>
      box(table.x + (i - 5.5) * 0.14, 0.89, table.z - 0.53, 0.09, 0.045, 0.09, material(0x34465b)));
    const updateMarkers = () => markers.forEach((marker, i) => {
      marker.visible = i < sequence.length;
      marker.material.color.setHex(i < entered ? 0x76c98b : 0x34465b);
    });
    updateMarkers();
    const show = () => {
      phase = 'show'; elapsed = 0; entered = 0;
      updateMarkers();
      indicator.material.color.setHex(0xf4bd68);
    };
    const reset = () => {
      sequence = Array.from({ length: 3 }, () => Math.floor(Math.random() * 3));
      show();
    };
    // Keep each tile identifiable even when the sequence is not flashing.
    let paintedTile = null;
    const paint = active => {
      if (paintedTile === active) return;
      paintedTile = active;
      tiles.forEach((tile, i) => {
        tile.material.color.setHex(colors[i]).multiplyScalar(i === active ? 1 : 0.32);
        tile.material.emissive.setHex(colors[i]);
        tile.material.emissiveIntensity = i === active ? 0.45 : 0;
        // Raise the active tile as a second cue independent of colour.
        tile.position.y = i === active ? 0.91 : 0.79;
        memorySymbols[i].position.y = tile.position.y + 0.075;
      });
    };
    paint(-1);
    hooks.on('frame', dt => {
      if (!group.visible) return;
      if (phase === 'input') {
        elapsed += dt;
        if (elapsed >= 0.18) paint(-1);
        return;
      }
      if (phase !== 'show') return;
      elapsed += dt;
      const step = Math.floor(elapsed / 0.8);
      if (step >= sequence.length) {
        phase = 'input'; elapsed = 0; paint(-1);
        indicator.material.color.setHex(0x75d9e8);
      } else paint(elapsed % 0.8 < 0.5 ? sequence[step] : -1);
    });
    for (let i = 0; i < tiles.length; i++) {
      exhibit('ai-test-memory-' + i, () => ({
        target: { x: x + table.x + (i - 1) * 0.75, z: z + table.z + 1.05 },
        reach: 0.48,
        name: text('memory.' + phase, { entered, count: sequence.length }),
        verb: text(phase === 'input' ? 'memory.color.' + (i + 1) : phase === 'show' ? 'memory.watch' : 'memory.start'),
        run: () => {
          if (phase === 'show') return;
          if (phase === 'won' && sequence.length < maxSequence) {
            sequence.push(Math.floor(Math.random() * tiles.length));
            show(); return;
          }
          if (phase !== 'input') { reset(); return; }
          if (sequence[entered] !== i) {
            phase = 'lost'; indicator.material.color.setHex(0xe57373); paint(-1); return;
          }
          entered++;
          updateMarkers();
          paint(i);
          elapsed = 0;
          if (entered === sequence.length) {
            phase = 'won'; indicator.material.color.setHex(0x76c98b); paint(-1);
          }
        }
      }));
    }
  }
  // E: a miniature theatre with three interchangeable stage scenes.
  // West-east doorway is on the south side; keep the stage in the north-east corner.
  {
    const stage = roomPoint('E', 3.4, -3.4);
    const scenes = [
      { sky: 0x233653, ground: 0x41634e, prop: 0x99b8ce },
      { sky: 0xd68c65, ground: 0xc8a36c, prop: 0xffd79a },
      { sky: 0x164e63, ground: 0x287c83, prop: 0x85ded2 }
    ];
    box(stage.x, 0.28, stage.z, 2.8, 0.56, 2.2, wood);
    const ground = box(stage.x, 0.59, stage.z, 2.5, 0.06, 1.9, material(scenes[0].ground));
    const backdrop = box(stage.x, 1.38, stage.z - 0.96, 2.6, 1.6, 0.12, material(scenes[0].sky));
    const props = scenes.map((_, i) => {
      const set = new THREE.Group();
      set.position.set(x + stage.x, 0.62, z + stage.z);
      group.add(set);
      for (let j = 0; j < 3; j++) {
        const geometry = i === 0 ? new THREE.ConeGeometry(0.22, 0.7, 8) :
          i === 1 ? new THREE.ConeGeometry(0.3, 0.48, 4) :
            new THREE.BoxGeometry(0.28, 0.4 + j * 0.16, 0.28);
        const prop = new THREE.Mesh(geometry, material(scenes[i].prop));
        prop.position.set((j - 1) * 0.68, i === 0 ? 0.35 : i === 1 ? 0.24 : (0.4 + j * 0.16) / 2, -0.15);
        set.add(prop);
      }
      return set;
    });
    let sceneIndex = 0;
    // Each scene has a different choreography, so changing scenery also
    // changes the miniature performance rather than just its palette.
    let stageTime = 0;
    // A second control lets visitors direct the performance without changing scenery.
    const tempos = [1, 0, 0.35, 2];
    let tempoIndex = 0;
    const tempoLamp = new THREE.MeshBasicMaterial({ color: 0x76c98b });
    box(stage.x + 0.95, 0.42, stage.z + 1.12, 0.32, 0.2, 0.04, tempoLamp);
    const tempoLabels = ['1×', 'Ⅱ', '0.35×', '2×'];
    const tempoFaces = tempoLabels.map(label => new THREE.MeshBasicMaterial({
      map: canvasTexture(256, 128, (ctx, w, h) => {
        ctx.fillStyle = '#20313b'; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#ffffff'; ctx.font = 'bold 64px sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(label, w / 2, h / 2);
      })
    }));
    const tempoSign = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.15), tempoFaces[0]);
    tempoSign.position.set(x + stage.x + 0.95, 0.42, z + stage.z + 1.145);
    group.add(tempoSign);
    exhibit('ai-test-theatre-tempo', () => ({
      target: { x: x + stage.x + 1.15, z: z + stage.z + 1.55 }, reach: 0.45,
      name: `${text('theatre', { scene: text('theatre.' + (sceneIndex + 1)) })} · ${tempoLabels[tempoIndex]}`,
      verb: `→ ${tempoLabels[(tempoIndex + 1) % tempos.length]}`,
      run: () => {
        tempoIndex = (tempoIndex + 1) % tempos.length;
        tempoSign.material = tempoFaces[tempoIndex];
        tempoLamp.color.setHex([0x76c98b, 0xe57373, 0x75d9e8, 0xf5bd68][tempoIndex]);
      }
    }));
    hooks.on('frame', dt => {
      if (!group.visible || tempos[tempoIndex] === 0) return;
      stageTime = (stageTime + dt * tempos[tempoIndex]) % (Math.PI * 20);
      props[sceneIndex].children.forEach((prop, i) => {
        const phase = stageTime + i * Math.PI * 2 / 3;
        prop.position.z = -0.15 + Math.sin(phase) * [0.22, 0.12, 0.30][sceneIndex];
        prop.rotation.y = Math.sin(phase * 0.5) * [0.45, 0.8, 0.25][sceneIndex];
        prop.rotation.z = sceneIndex === 0 ? Math.sin(phase) * 0.12 : 0;
      });
    });
    const updateStage = () => {
      ground.material.color.setHex(scenes[sceneIndex].ground);
      backdrop.material.color.setHex(scenes[sceneIndex].sky);
      stageTime = 0;
      props.forEach((set, i) => {
        set.visible = i === sceneIndex;
        set.children.forEach(prop => { prop.position.z = -0.15; prop.rotation.set(0, 0, 0); });
      });
    };
    updateStage();
    colliders.push({ minX: x + stage.x - 1.4, maxX: x + stage.x + 1.4,
      minZ: z + stage.z - 1.1, maxZ: z + stage.z + 1.1, topY: 2.18 });
    exhibit('ai-test-mini-theatre', () => ({
      target: { x: x + stage.x, z: z + stage.z + 1.55 }, reach: 0.7,
      name: text('theatre', { scene: text('theatre.' + (sceneIndex + 1)) }), verb: text('theatre.verb'),
      run: () => { sceneIndex = (sceneIndex + 1) % scenes.length; updateStage(); }
    }));
  }
  // C: a sheltered rest alcove, with a bench and a timber canopy.
  // The west wall is solid; leave the north/south doorway approaches open.
  {
    const alcove = roomPoint('C', -4.5, 0);
    const cushion = material(0x647f76);
    const canopy = material(0xbda47d);
    box(alcove.x, 0.22, alcove.z, 0.75, 0.44, 2.8, wood);
    box(alcove.x, 0.49, alcove.z, 0.75, 0.1, 2.7, cushion);
    box(alcove.x - 0.39, 0.8, alcove.z, 0.12, 0.7, 2.8, wood);
    for (const dz of [-1.5, 1.5]) {
      box(alcove.x - 0.65, 1.25, alcove.z + dz, 0.12, 2.5, 0.12, wood);
    }
    box(alcove.x - 0.15, 2.55, alcove.z, 1.7, 0.12, 3.2, canopy);
    for (const dz of [-1.2, -0.6, 0, 0.6, 1.2]) {
      box(alcove.x - 0.15, 2.45, alcove.z + dz, 1.65, 0.08, 0.1, wood);
    }
    colliders.push({ minX: x + alcove.x - 0.45, maxX: x + alcove.x + 0.375,
      minZ: z + alcove.z - 1.4, maxZ: z + alcove.z + 1.4, topY: 0.54 });
    for (const dz of [-1.5, 1.5]) {
      colliders.push({ minX: x + alcove.x - 0.71, maxX: x + alcove.x - 0.59,
        minZ: z + alcove.z + dz - 0.06, maxZ: z + alcove.z + dz + 0.06, topY: 2.5 });
    }
  }
  // D: a globe inside a browser window, mounted on the solid west wall.
  // The doorway to H and the spectrum wall stay clear. Visitors can change
  // the season, move a city marker around the graticule, or hold the spin.
  {
    const panelZ = roomPoint('D').z;
    box(-5.84, 1.62, panelZ, 0.12, 2.24, 2.7, frame);
    box(-5.76, 2.58, panelZ, 0.08, 0.3, 2.7, trim);
    for (const [dz, color] of [[-1.12, 0xe57373], [-0.86, 0xf5bd68], [-0.6, 0x76c98b]]) {
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8),
        new THREE.MeshBasicMaterial({ color }));
      dot.position.set(x - 5.7, 2.58, z + panelZ + dz);
      group.add(dot);
    }
    box(-5.72, 2.58, panelZ + 0.42, 0.05, 0.15, 1.55, display);
    const spaceBackdrop = new THREE.Mesh(new THREE.PlaneGeometry(2.62, 1.98),
      new THREE.MeshBasicMaterial({
        map: canvasTexture(512, 384, (ctx, w, h) => {
          const gradient = ctx.createLinearGradient(0, 0, w, h);
          gradient.addColorStop(0, '#101a3a');
          gradient.addColorStop(0.45, '#1d2a5e');
          gradient.addColorStop(0.75, '#123a5e');
          gradient.addColorStop(1, '#0b4a56');
          ctx.fillStyle = gradient;
          ctx.fillRect(0, 0, w, h);
          for (const [nx, ny, radius, color] of [
            [120, 90, 130, 'rgba(124,93,250,0.35)'], [410, 300, 150, 'rgba(45,212,191,0.28)'],
            [430, 70, 90, 'rgba(244,114,182,0.22)']
          ]) {
            const nebula = ctx.createRadialGradient(nx, ny, 0, nx, ny, radius);
            nebula.addColorStop(0, color);
            nebula.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = nebula;
            ctx.fillRect(nx - radius, ny - radius, radius * 2, radius * 2);
          }
          ctx.fillStyle = '#ffffff';
          for (let i = 0; i < 180; i++) {
            ctx.globalAlpha = 0.25 + (i * 37 % 100) / 140;
            ctx.beginPath();
            ctx.arc((i * 173) % w, (i * 269) % h, i % 9 === 0 ? 2 : 1.1, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        })
      }));
    spaceBackdrop.position.set(x - 5.77, 1.48, z + panelZ);
    spaceBackdrop.rotation.y = Math.PI / 2;
    group.add(spaceBackdrop);
    const globeCenter = new THREE.Vector3(x - 5.08, 1.42, z + panelZ);
    const globeRadius = 0.62;
    const oceanTexture = canvasTexture(512, 256, (ctx, w, h) => {
      const gradient = ctx.createLinearGradient(0, 0, 0, h);
      gradient.addColorStop(0, '#bfe3f2');
      gradient.addColorStop(0.18, '#2a7ab0');
      gradient.addColorStop(0.5, '#1b9aaa');
      gradient.addColorStop(0.82, '#2563a8');
      gradient.addColorStop(1, '#d8eef7');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 700; i++) {
        ctx.fillStyle = i % 3 ? 'rgba(255,255,255,0.10)' : 'rgba(8,47,73,0.16)';
        ctx.beginPath();
        ctx.ellipse((i * 197) % w, (i * 113) % h, 3 + i % 9, 1.5 + i % 3, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    const ocean = new THREE.Mesh(new THREE.SphereGeometry(globeRadius, 32, 20),
      new THREE.MeshStandardMaterial({
        map: oceanTexture, roughness: 0.35,
        emissive: 0xffffff, emissiveMap: oceanTexture, emissiveIntensity: 0.28
      }));
    ocean.position.copy(globeCenter);
    group.add(ocean);
    const atmosphere = new THREE.Mesh(new THREE.SphereGeometry(globeRadius * 1.12, 32, 20),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8, transparent: true, opacity: 0.13,
        side: THREE.BackSide, depthWrite: false, blending: THREE.AdditiveBlending
      }));
    atmosphere.position.copy(globeCenter);
    group.add(atmosphere);
    const tilt = new THREE.Group();
    tilt.position.copy(globeCenter);
    tilt.rotation.z = -23.4 * Math.PI / 180;
    group.add(tilt);
    const spin = new THREE.Group();
    tilt.add(spin);
    const pointOnGlobe = (latitude, longitude, scale = 1.01) => {
      const phi = latitude * Math.PI / 180, theta = longitude * Math.PI / 180;
      const radius = globeRadius * scale;
      return [radius * Math.cos(phi) * Math.sin(theta), radius * Math.sin(phi),
        radius * Math.cos(phi) * Math.cos(theta)];
    };
    const graticulePoints = [];
    for (let latitude = -60; latitude <= 60; latitude += 30) {
      for (let longitude = -180; longitude < 180; longitude += 10) {
        graticulePoints.push(...pointOnGlobe(latitude, longitude),
          ...pointOnGlobe(latitude, longitude + 10));
      }
    }
    for (let longitude = -150; longitude <= 180; longitude += 30) {
      for (let latitude = -80; latitude < 80; latitude += 10) {
        graticulePoints.push(...pointOnGlobe(latitude, longitude),
          ...pointOnGlobe(latitude + 10, longitude));
      }
    }
    const graticuleGeometry = new THREE.BufferGeometry();
    graticuleGeometry.setAttribute('position',
      new THREE.Float32BufferAttribute(graticulePoints, 3));
    spin.add(new THREE.LineSegments(graticuleGeometry, new THREE.LineBasicMaterial({
      color: 0x9edce8, transparent: true, opacity: 0.75
    })));
    // Stylised continents as a dot map over the ocean.
    const continents = [
      [46, -102, 17, 34], [-14, -61, 19, 14], [6, 21, 27, 21], [49, 68, 17, 68],
      [16, 104, 12, 15], [-25, 134, 10, 16], [37, 138, 5, 4], [72, -40, 8, 18]
    ];
    const landPoints = [], landColors = [];
    for (let latitude = -58; latitude <= 78; latitude += 4) {
      for (let longitude = -178; longitude <= 178; longitude += 4) {
        const onLand = continents.some(([lat, lon, latRadius, lonRadius]) => {
          const dLon = Math.atan2(Math.sin((longitude - lon) * Math.PI / 180),
            Math.cos((longitude - lon) * Math.PI / 180)) * 180 / Math.PI;
          return ((latitude - lat) / latRadius) ** 2 + (dLon / lonRadius) ** 2 < 1;
        });
        if (onLand) {
          landPoints.push(...pointOnGlobe(latitude, longitude, 1.012));
          const landColor = new THREE.Color(
            Math.abs(latitude) > 62 ? 0xf2f7f5 : Math.abs(latitude) < 24 ? 0x4caf6d : 0xc2b280);
          landColors.push(landColor.r, landColor.g, landColor.b);
        }
      }
    }
    const landGeometry = new THREE.BufferGeometry();
    landGeometry.setAttribute('position', new THREE.Float32BufferAttribute(landPoints, 3));
    landGeometry.setAttribute('color', new THREE.Float32BufferAttribute(landColors, 3));
    spin.add(new THREE.Points(landGeometry, new THREE.PointsMaterial({
      vertexColors: true, size: 0.036, transparent: true, opacity: 0.95
    })));
    const axis = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.55, 8), trim);
    tilt.add(axis);
    // Deterministic cloud bands drift a little faster than the surface.
    const clouds = new THREE.Group();
    tilt.add(clouds);
    const cloudPoints = [];
    for (let i = 0; i < 18; i++) {
      const latitude = -52 + (i * 37) % 104, start = (i * 53) % 360;
      for (let step = 0; step < 4; step++) {
        cloudPoints.push(...pointOnGlobe(latitude, start + step * 9, 1.04),
          ...pointOnGlobe(latitude + 2, start + (step + 1) * 9, 1.04));
      }
    }
    const cloudGeometry = new THREE.BufferGeometry();
    cloudGeometry.setAttribute('position', new THREE.Float32BufferAttribute(cloudPoints, 3));
    clouds.add(new THREE.LineSegments(cloudGeometry, new THREE.LineBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.55
    })));
    const auroraMaterial = new THREE.MeshBasicMaterial({
      color: 0x5eead4, transparent: true, opacity: 0.45,
      depthWrite: false, blending: THREE.AdditiveBlending
    });
    const aurora = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.045, 8, 48), auroraMaterial);
    aurora.position.y = globeRadius * 1.08;
    aurora.rotation.x = Math.PI / 2;
    tilt.add(aurora);
    const cities = [[35.68, 139.69], [51.5, -0.12], [40.71, -74.01], [-33.87, 151.21]];
    let city = 0;
    const marker = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xf5bd68 }));
    spin.add(marker);
    const markerRing = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.012, 8, 32),
      new THREE.MeshBasicMaterial({ color: 0xf5bd68, transparent: true, opacity: 0.85 }));
    spin.add(markerRing);
    const updateCity = () => {
      marker.position.set(...pointOnGlobe(...cities[city], 1.04));
      markerRing.position.set(...pointOnGlobe(...cities[city], 1.03));
      markerRing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1),
        markerRing.position.clone().normalize());
    };
    updateCity();
    // The sun is an icon on the browser panel; only its direction, shown by
    // the terminator ring, reaches into the room, so no prop blocks the path.
    const seasons = [
      { icon: [2.2, -1], direction: [0.85, 0.45, -0.35] },
      { icon: [1.42, -1.12], direction: [1, 0, 0] },
      { icon: [0.68, 1], direction: [0.85, -0.45, 0.35] }
    ];
    let season = 0;
    const sun = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffd166 }));
    group.add(sun);
    const terminator = new THREE.Mesh(new THREE.TorusGeometry(globeRadius * 1.02, 0.012, 8, 64),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 }));
    terminator.position.copy(globeCenter);
    group.add(terminator);
    const updateSeason = () => {
      const [iconY, iconDz] = seasons[season].icon;
      sun.position.set(x - 5.68, iconY, z + panelZ + iconDz);
      terminator.lookAt(globeCenter.clone().add(new THREE.Vector3(...seasons[season].direction)));
    };
    updateSeason();
    // A small satellite cursor circles in the plane of the browser window.
    const satellite = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xffffff }));
    group.add(satellite);
    const moon = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12),
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.9 }));
    group.add(moon);
    colliders.push({ minX: x - 5.9, maxX: x - 4.4,
      minZ: z + panelZ - 1.4, maxZ: z + panelZ + 1.4, topY: 2.74 });
    exhibit('ai-test-globe-browser', () => ({
      target: { x: x - 3.8, z: z + panelZ }, reach: 1.05,
      name: text('globe', {
        season: text('globe.season.' + (season + 1)),
        city: text('globe.city.' + (city + 1))
      }),
      verb: text('globe.verb'),
      run: () => { season = (season + 1) % seasons.length; updateSeason(); }
    }));
    box(-5.84, 1.25, panelZ - 1.62, 0.12, 0.38, 0.48, frame);
    box(-5.75, 1.25, panelZ - 1.62, 0.06, 0.22, 0.32,
      new THREE.MeshBasicMaterial({ color: 0xf5bd68 }));
    exhibit('ai-test-globe-city', () => ({
      target: { x: x - 4.65, z: z + panelZ - 1.62 }, reach: 0.65,
      name: text('globeCity', { city: text('globe.city.' + (city + 1)) }),
      verb: text('globeCity.verb'),
      run: () => { city = (city + 1) % cities.length; updateCity(); }
    }));
    let spinning = true, orbitTime = 0;
    const spinLamp = new THREE.MeshBasicMaterial({ color: 0x75d9e8 });
    box(-5.84, 1.25, panelZ + 1.62, 0.12, 0.38, 0.48, frame);
    box(-5.75, 1.25, panelZ + 1.62, 0.06, 0.22, 0.32, spinLamp);
    exhibit('ai-test-globe-spin', () => ({
      target: { x: x - 4.65, z: z + panelZ + 1.62 }, reach: 0.65,
      name: text(spinning ? 'globeSpin.spinning' : 'globeSpin.held'),
      verb: text(spinning ? 'globeSpin.hold' : 'globeSpin.resume'),
      run: () => {
        spinning = !spinning;
        spinLamp.color.setHex(spinning ? 0x75d9e8 : 0xf5bd68);
      }
    }));
    hooks.on('frame', dt => {
      if (!group.visible) return;
      orbitTime += dt;
      satellite.position.set(x - 4.92, 1.42 + Math.sin(orbitTime * 0.7) * 0.88,
        z + panelZ + Math.cos(orbitTime * 0.7) * 0.88);
      marker.scale.setScalar(1 + Math.sin(orbitTime * 3) * 0.18);
      markerRing.scale.setScalar(1 + Math.sin(orbitTime * 3) * 0.22);
      moon.position.set(x - 4.88, 1.42 + Math.sin(-orbitTime * 0.32 + Math.PI) * 0.98,
        z + panelZ + Math.cos(-orbitTime * 0.32 + Math.PI) * 0.98);
      auroraMaterial.opacity = [0.16, 0.34, 0.55][season] + Math.sin(orbitTime * 1.7) * 0.12;
      aurora.scale.setScalar(1 + Math.sin(orbitTime * 1.1) * 0.07);
      if (spinning) {
        spin.rotation.y += dt * 0.45;
        clouds.rotation.y += dt * 0.58;
      }
    });
  }
  // C: a weather dome in the north-east corner, opposite the rest alcove.
  // Four seasons share one terrarium: falling petals, rain, leaves or snow
  // change the tree and ground with them, and the wind can be raised or the
  // precipitation held still for a closer look.
  {
    const dome = roomPoint('C', 3.6, -3.6);
    box(dome.x, 0.36, dome.z, 2.6, 0.72, 2.6, wood);
    colliders.push({ minX: x + dome.x - 1.3, maxX: x + dome.x + 1.3,
      minZ: z + dome.z - 1.3, maxZ: z + dome.z + 1.3, topY: 0.8 });
    const groundMaterial = material(0x7fae6a);
    const ground = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 0.08, 32),
      groundMaterial);
    ground.position.set(x + dome.x, 0.76, z + dome.z);
    group.add(ground);
    const pond = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.025, 24),
      new THREE.MeshStandardMaterial({ color: 0x3b82a6, roughness: 0.25 }));
    pond.position.set(x + dome.x + 0.48, 0.81, z + dome.z + 0.42);
    group.add(pond);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.09, 0.78, 10), wood);
    trunk.position.set(x + dome.x - 0.18, 1.16, z + dome.z - 0.12);
    group.add(trunk);
    const foliageMaterial = material(0xf2a7c3);
    const foliage = new THREE.Group();
    foliage.position.set(x + dome.x - 0.18, 1.52, z + dome.z - 0.12);
    group.add(foliage);
    for (const [dx, dy, dz, radius] of [
      [0, 0.12, 0, 0.34], [-0.28, -0.05, 0.08, 0.24], [0.27, -0.02, -0.06, 0.26]
    ]) {
      const crown = new THREE.Mesh(new THREE.SphereGeometry(radius, 16, 12), foliageMaterial);
      crown.position.set(dx, dy, dz);
      foliage.add(crown);
    }
    for (const [dx, dz, scale] of [[-0.62, 0.48, 0.16], [0.72, -0.5, 0.13]]) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(scale, 0), material(0x666b70));
      rock.scale.y = 0.65;
      rock.position.set(x + dome.x + dx, 0.86, z + dome.z + dz);
      group.add(rock);
    }
    const glass = new THREE.Mesh(
      new THREE.SphereGeometry(1.08, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: 0xbfe8f2, transparent: true, opacity: 0.16,
        side: THREE.DoubleSide, depthWrite: false, roughness: 0.15
      }));
    glass.position.set(x + dome.x, 0.8, z + dome.z);
    group.add(glass);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.03, 8, 48), trim);
    rim.position.copy(glass.position);
    rim.rotation.x = Math.PI / 2;
    group.add(rim);
    // A rainbow fades in while it rains inside the dome.
    const rainbowMaterials = [0xe15a5a, 0xf59e0b, 0xfacc15, 0x76c98b, 0x38bdf8, 0xa78bfa]
      .map((color, i) => {
        const rainbowMaterial = new THREE.MeshBasicMaterial({
          color, transparent: true, opacity: 0, depthWrite: false
        });
        const arc = new THREE.Mesh(
          new THREE.TorusGeometry(0.94 - i * 0.045, 0.021, 8, 48, Math.PI), rainbowMaterial);
        arc.position.set(x + dome.x, 0.82, z + dome.z - 0.28);
        group.add(arc);
        return rainbowMaterial;
      });
    const weathers = [
      { particle: 0xf6b8d0, size: 0.045, fall: 0.18, sway: 0.3,
        foliage: 0xf2a7c3, ground: 0x7fae6a },
      { particle: 0x8fd3ff, size: 0.03, fall: 0.95, sway: 0.05,
        foliage: 0x4e9a51, ground: 0x5d7d5a },
      { particle: 0xe08a3c, size: 0.05, fall: 0.28, sway: 0.4,
        foliage: 0xd97742, ground: 0x9a7b4f },
      { particle: 0xffffff, size: 0.04, fall: 0.22, sway: 0.2,
        foliage: 0xdfe9e4, ground: 0xe8f0f2 }
    ];
    let weather = 0, wind = 0, precipitating = true, weatherTime = 0;
    const winds = [0, 0.18, 0.45];
    const particleCount = 260;
    const particlePositions = new Float32Array(particleCount * 3);
    const particleSeeds = new Float32Array(particleCount);
    const scatter = (i, top) => {
      const seed = Math.abs(Math.sin(i * 127.1 + weatherTime * 311.7)) % 1;
      const angle = seed * Math.PI * 2, radius = Math.sqrt((i * 37 % 100) / 100) * 0.92;
      particlePositions[i * 3] = Math.cos(angle) * radius;
      particlePositions[i * 3 + 1] = top ? 1.02 : (i * 53 % 100) / 100;
      particlePositions[i * 3 + 2] = Math.sin(angle) * radius;
      particleSeeds[i] = 0.55 + (i * 29 % 100) / 100;
    };
    for (let i = 0; i < particleCount; i++) scatter(i, false);
    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute('position',
      new THREE.BufferAttribute(particlePositions, 3));
    const particleMaterial = new THREE.PointsMaterial({
      color: weathers[0].particle, size: weathers[0].size,
      transparent: true, opacity: 0.9, depthWrite: false
    });
    const particles = new THREE.Points(particleGeometry, particleMaterial);
    particles.position.set(x + dome.x, 0.82, z + dome.z);
    particles.frustumCulled = false;
    group.add(particles);
    const weatherButton = new THREE.MeshBasicMaterial({ color: weathers[0].particle });
    const updateWeather = () => {
      const current = weathers[weather];
      particleMaterial.color.setHex(current.particle);
      particleMaterial.size = current.size;
      foliageMaterial.color.setHex(current.foliage);
      groundMaterial.color.setHex(current.ground);
      weatherButton.color.setHex(current.particle);
    };
    updateWeather();
    const controls = [
      ['ai-test-weather-dome', -0.8, weatherButton,
        () => text('weather', { season: text('weather.season.' + (weather + 1)) }),
        () => text('weather.verb'),
        () => { weather = (weather + 1) % weathers.length; updateWeather(); }],
      ['ai-test-weather-wind', 0, new THREE.MeshBasicMaterial({ color: 0x75d9e8 }),
        () => text('weatherWind', { wind: text('weatherWind.' + (wind + 1)) }),
        () => text('weatherWind.verb'),
        () => { wind = (wind + 1) % winds.length; }],
      ['ai-test-weather-pause', 0.8, new THREE.MeshBasicMaterial({ color: 0x76c98b }),
        () => text(precipitating ? 'weatherPause.running' : 'weatherPause.held'),
        () => text(precipitating ? 'weatherPause.hold' : 'weatherPause.resume'),
        () => { precipitating = !precipitating; }]
    ];
    for (const [id, offset, buttonMaterial, name, verb, run] of controls) {
      box(dome.x + offset, 0.79, dome.z + 1.05, 0.26, 0.14, 0.26, buttonMaterial);
      exhibit(id, () => ({
        target: { x: x + dome.x + offset, z: z + dome.z + 1.7 },
        reach: 0.6, name: name(), verb: verb(), run
      }));
    }
    hooks.on('frame', dt => {
      if (!group.visible) return;
      weatherTime += dt;
      foliage.rotation.z = Math.sin(weatherTime * 1.3) * 0.025 * (1 + wind * 2);
      const rainbowTarget = weather === 1 && precipitating ? 0.72 : 0;
      for (const rainbowMaterial of rainbowMaterials) {
        rainbowMaterial.opacity += (rainbowTarget - rainbowMaterial.opacity) * Math.min(1, dt * 1.5);
      }
      if (!precipitating) return;
      const current = weathers[weather];
      for (let i = 0; i < particleCount; i++) {
        particlePositions[i * 3 + 1] -= current.fall * particleSeeds[i] * dt;
        particlePositions[i * 3] +=
          (Math.sin(weatherTime * 2 + i) * current.sway + winds[wind]) * dt;
        if (particlePositions[i * 3] > 0.98) particlePositions[i * 3] -= 1.96;
        if (particlePositions[i * 3 + 1] < 0.02) scatter(i, true);
      }
      particleGeometry.attributes.position.needsUpdate = true;
    });
  }
  // B: a dream aquarium in the north-east corner, beside the nursery.
  // A school of procedural fish circles the tank with jellyfish, bubbles
  // and swaying seaweed; visitors can recolor the whole tank, raise the
  // current, or scatter food and watch the school gather at the surface.
  {
    const tank = roomPoint('B', 3.6, -3.6);
    box(tank.x, 0.36, tank.z, 2.6, 0.72, 1.7, wood);
    colliders.push({ minX: x + tank.x - 1.3, maxX: x + tank.x + 1.3,
      minZ: z + tank.z - 0.85, maxZ: z + tank.z + 0.85, topY: 0.8 });
    const waterMaterial = new THREE.MeshStandardMaterial({
      color: 0x1d6f8e, transparent: true, opacity: 0.2, depthWrite: false, roughness: 0.2
    });
    box(tank.x, 1.4, tank.z, 2.26, 1.2, 1.31, waterMaterial);
    const backdropMaterial = new THREE.MeshBasicMaterial({
      map: canvasTexture(512, 288, (ctx, w, h) => {
        const gradient = ctx.createLinearGradient(0, 0, 0, h);
        gradient.addColorStop(0, '#7dd3e8');
        gradient.addColorStop(0.35, '#2a9db8');
        gradient.addColorStop(0.75, '#14607e');
        gradient.addColorStop(1, '#0a3550');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = 'rgba(255,255,255,0.13)';
        for (let i = 0; i < 6; i++) {
          ctx.beginPath();
          ctx.moveTo(30 + i * 85, 0);
          ctx.lineTo(75 + i * 85, 0);
          ctx.lineTo(20 + i * 85, h);
          ctx.lineTo(-30 + i * 85, h);
          ctx.closePath();
          ctx.fill();
        }
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        for (let i = 0; i < 90; i++) {
          ctx.beginPath();
          ctx.arc((i * 149) % w, (i * 211) % h, 1 + i % 3, 0, Math.PI * 2);
          ctx.fill();
        }
      })
    });
    const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(2.26, 1.2), backdropMaterial);
    backdrop.position.set(x + tank.x, 1.4, z + tank.z - 0.63);
    group.add(backdrop);
    const surface = new THREE.Mesh(new THREE.PlaneGeometry(2.26, 1.31),
      new THREE.MeshBasicMaterial({
        transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide,
        map: canvasTexture(256, 160, (ctx, w, h) => {
          ctx.fillStyle = 'rgba(125,211,232,0.35)';
          ctx.fillRect(0, 0, w, h);
          ctx.strokeStyle = 'rgba(255,255,255,0.75)';
          ctx.lineWidth = 2;
          for (let i = 0; i < 26; i++) {
            ctx.beginPath();
            ctx.ellipse((i * 83) % w, (i * 47) % h, 14 + i % 22, 4 + i % 6, 0.3, 0, Math.PI * 2);
            ctx.stroke();
          }
        })
      }));
    surface.rotation.x = -Math.PI / 2;
    surface.position.set(x + tank.x, 1.98, z + tank.z);
    group.add(surface);
    box(tank.x, 0.84, tank.z, 2.26, 0.1, 1.31, new THREE.MeshStandardMaterial({
      roughness: 0.95,
      map: canvasTexture(256, 160, (ctx, w, h) => {
        const gradient = ctx.createLinearGradient(0, 0, w, h);
        gradient.addColorStop(0, '#e8d5a8');
        gradient.addColorStop(0.55, '#d9c49a');
        gradient.addColorStop(1, '#b89a6a');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 900; i++) {
          ctx.fillStyle = ['#fff6dd', '#a8895a', '#8a6d42', '#e8b4b8'][i % 4];
          ctx.fillRect((i * 131) % w, (i * 71) % h, 2, 2);
        }
      })
    }));
    const glassMaterial = new THREE.MeshStandardMaterial({
      color: 0xcfeef7, transparent: true, opacity: 0.12,
      side: THREE.DoubleSide, depthWrite: false, roughness: 0.1
    });
    box(tank.x, 1.42, tank.z, 2.34, 1.28, 1.39, glassMaterial);
    for (const dy of [0.78, 2.06]) box(tank.x, dy, tank.z, 2.42, 0.07, 1.47, trim);
    for (const dx of [-1.18, 1.18]) for (const dz of [-0.7, 0.7]) {
      box(tank.x + dx, 1.42, tank.z + dz, 0.07, 1.28, 0.07, trim);
    }
    const coralMaterial = material(0xf472b6);
    for (const [dx, dz, height] of [[-0.85, -0.35, 0.42], [-0.68, -0.28, 0.3], [0.88, 0.38, 0.36]]) {
      const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.05, height, 7),
        coralMaterial);
      branch.position.set(x + tank.x + dx, 0.89 + height / 2, z + tank.z + dz);
      branch.rotation.z = dx > 0 ? -0.25 : 0.3;
      group.add(branch);
    }
    const seaweed = [];
    for (let i = 0; i < 6; i++) {
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.72, 6), material(0x2f9e6e));
      blade.position.set(x + tank.x - 1 + i * 0.4, 1.24, z + tank.z - 0.52 + (i % 2) * 0.16);
      group.add(blade);
      seaweed.push(blade);
    }
    box(tank.x + 0.55, 0.96, tank.z - 0.32, 0.42, 0.2, 0.3, wood);
    box(tank.x + 0.55, 1.08, tank.z - 0.32, 0.44, 0.06, 0.32,
      new THREE.MeshBasicMaterial({ color: 0xf5bd68 }));
    const themes = [
      { fish: [0xf59e0b, 0x38bdf8, 0xf472b6], water: 0x1d6f8e, coral: 0xf472b6, tint: 0xffffff },
      { fish: [0x818cf8, 0x22d3ee, 0xa78bfa], water: 0x1e2a5a, coral: 0x818cf8, tint: 0x8fa8e8 },
      { fish: [0xfb923c, 0xf43f5e, 0xfacc15], water: 0x7c3f58, coral: 0xfb923c, tint: 0xffc4a3 },
      { fish: [0x5eead4, 0xa3e635, 0x67e8f9], water: 0x134e4a, coral: 0x5eead4, tint: 0xa7f3d0 }
    ];
    let theme = 0, current = 0, feeding = false, tankTime = 0;
    const currents = [0.55, 1, 1.8];
    const fishTexture = canvasTexture(128, 64, (ctx, w, h) => {
      const gradient = ctx.createLinearGradient(0, 0, 0, h);
      gradient.addColorStop(0, '#ffffff');
      gradient.addColorStop(0.55, '#d9d9d9');
      gradient.addColorStop(1, '#ffffff');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(40,40,60,0.55)';
      for (const stripeX of [18, 46, 74]) ctx.fillRect(stripeX, 0, 9, h);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.arc(108, 24, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#222233';
      ctx.beginPath();
      ctx.arc(109, 24, 2.6, 0, Math.PI * 2);
      ctx.fill();
    });
    const fishMaterials = themes[0].fish.map(color => new THREE.MeshStandardMaterial({
      color, map: fishTexture, roughness: 0.55
    }));
    const fish = [];
    for (let i = 0; i < 12; i++) {
      const swimmer = new THREE.Group();
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 10),
        fishMaterials[i % fishMaterials.length]);
      body.scale.set(0.45, 0.72, 1.65);
      swimmer.add(body);
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.16, 8),
        fishMaterials[i % fishMaterials.length]);
      tail.position.z = -0.19;
      tail.rotation.x = -Math.PI / 2;
      tail.scale.x = 0.3;
      swimmer.add(tail);
      group.add(swimmer);
      fish.push({ swimmer, tail, phase: i * Math.PI * 2 / 12,
        radiusX: 0.55 + (i % 4) * 0.14, radiusZ: 0.26 + (i % 3) * 0.11,
        baseY: 1.18 + (i % 5) * 0.14, speed: 0.5 + (i % 4) * 0.09 });
    }
    const turtle = new THREE.Group();
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.17, 18, 12), material(0x3f7d5a));
    shell.scale.set(1, 0.45, 1.25);
    turtle.add(shell);
    const turtleHead = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), material(0x6fae7e));
    turtleHead.position.set(0, 0.01, 0.24);
    turtle.add(turtleHead);
    const flippers = [];
    for (const [dx, dz] of [[-0.17, 0.12], [0.17, 0.12], [-0.15, -0.15], [0.15, -0.15]]) {
      const flipper = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.16, 8), material(0x6fae7e));
      flipper.position.set(dx, -0.02, dz);
      flipper.rotation.z = dx > 0 ? -Math.PI / 2 : Math.PI / 2;
      flipper.scale.z = 0.35;
      turtle.add(flipper);
      flippers.push(flipper);
    }
    group.add(turtle);
    const jellyMaterial = new THREE.MeshStandardMaterial({
      color: 0xf9a8d4, transparent: true, opacity: 0.55, depthWrite: false
    });
    const jellies = [];
    for (let i = 0; i < 3; i++) {
      const jelly = new THREE.Group();
      const bell = new THREE.Mesh(
        new THREE.SphereGeometry(0.15, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), jellyMaterial);
      jelly.add(bell);
      for (let t = 0; t < 5; t++) {
        const tentacle = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.34, 5),
          jellyMaterial);
        tentacle.position.set(Math.cos(t * 1.26) * 0.08, -0.17, Math.sin(t * 1.26) * 0.08);
        jelly.add(tentacle);
      }
      jelly.position.set(x + tank.x - 0.75 + i * 0.75, 1.68, z + tank.z + 0.3 - i * 0.24);
      group.add(jelly);
      jellies.push(jelly);
    }
    const bubbleCount = 90;
    const bubblePositions = new Float32Array(bubbleCount * 3);
    for (let i = 0; i < bubbleCount; i++) {
      bubblePositions[i * 3] = -1.05 + (i * 37 % 100) / 100 * 2.1;
      bubblePositions[i * 3 + 1] = (i * 53 % 100) / 100 * 1.05;
      bubblePositions[i * 3 + 2] = -0.55 + (i * 71 % 100) / 100 * 1.1;
    }
    const bubbleGeometry = new THREE.BufferGeometry();
    bubbleGeometry.setAttribute('position', new THREE.BufferAttribute(bubblePositions, 3));
    const bubbles = new THREE.Points(bubbleGeometry, new THREE.PointsMaterial({
      color: 0xe0f7ff, size: 0.028, transparent: true, opacity: 0.75, depthWrite: false
    }));
    bubbles.position.set(x + tank.x, 0.92, z + tank.z);
    bubbles.frustumCulled = false;
    group.add(bubbles);
    const foodCount = 70;
    const foodPositions = new Float32Array(foodCount * 3);
    for (let i = 0; i < foodCount; i++) {
      foodPositions[i * 3] = -0.4 + (i * 37 % 100) / 100 * 0.8;
      foodPositions[i * 3 + 1] = (i * 61 % 100) / 100 * 0.45;
      foodPositions[i * 3 + 2] = -0.25 + (i * 83 % 100) / 100 * 0.5;
    }
    const foodGeometry = new THREE.BufferGeometry();
    foodGeometry.setAttribute('position', new THREE.BufferAttribute(foodPositions, 3));
    const food = new THREE.Points(foodGeometry, new THREE.PointsMaterial({
      color: 0xf5bd68, size: 0.032, transparent: true, opacity: 0.95, depthWrite: false
    }));
    food.position.set(x + tank.x, 1.52, z + tank.z);
    food.frustumCulled = false;
    food.visible = false;
    group.add(food);
    const themeButton = new THREE.MeshBasicMaterial({ color: themes[0].fish[0] });
    const updateTheme = () => {
      themes[theme].fish.forEach((color, i) => fishMaterials[i].color.setHex(color));
      waterMaterial.color.setHex(themes[theme].water);
      backdropMaterial.color.setHex(themes[theme].tint);
      coralMaterial.color.setHex(themes[theme].coral);
      jellyMaterial.color.setHex(themes[theme].fish[2]);
      themeButton.color.setHex(themes[theme].fish[0]);
    };
    updateTheme();
    const controls = [
      ['ai-test-aquarium', -0.8, themeButton,
        () => text('aquarium', { theme: text('aquarium.theme.' + (theme + 1)) }),
        () => text('aquarium.verb'),
        () => { theme = (theme + 1) % themes.length; updateTheme(); }],
      ['ai-test-aquarium-current', 0, new THREE.MeshBasicMaterial({ color: 0x75d9e8 }),
        () => text('aquariumCurrent', { current: text('aquariumCurrent.' + (current + 1)) }),
        () => text('aquariumCurrent.verb'),
        () => { current = (current + 1) % currents.length; }],
      ['ai-test-aquarium-feed', 0.8, new THREE.MeshBasicMaterial({ color: 0xf5bd68 }),
        () => text(feeding ? 'aquariumFeed.feeding' : 'aquariumFeed.idle'),
        () => text(feeding ? 'aquariumFeed.stop' : 'aquariumFeed.scatter'),
        () => { feeding = !feeding; food.visible = feeding; }]
    ];
    for (const [id, offset, buttonMaterial, name, verb, run] of controls) {
      box(tank.x + offset, 0.79, tank.z + 0.68, 0.26, 0.14, 0.26, buttonMaterial);
      exhibit(id, () => ({
        target: { x: x + tank.x + offset, z: z + tank.z + 1.35 },
        reach: 0.6, name: name(), verb: verb(), run
      }));
    }
    const desired = new THREE.Vector3(), ahead = new THREE.Vector3();
    hooks.on('frame', dt => {
      if (!group.visible) return;
      tankTime += dt;
      const direction = current === 2 ? -1 : 1;
      for (const [i, entry] of fish.entries()) {
        const angle = entry.phase + tankTime * entry.speed * currents[current] * direction;
        if (feeding) {
          desired.set(x + tank.x + Math.cos(i * 2.4) * 0.42,
            1.78 + Math.sin(tankTime * 3 + i) * 0.05,
            z + tank.z + Math.sin(i * 2.4) * 0.28);
          ahead.set(x + tank.x, 1.95, z + tank.z);
        } else {
          desired.set(x + tank.x + Math.cos(angle) * entry.radiusX,
            entry.baseY + Math.sin(tankTime * 1.4 + entry.phase) * 0.09,
            z + tank.z + Math.sin(angle) * entry.radiusZ);
          const next = angle + 0.1 * direction;
          ahead.set(x + tank.x + Math.cos(next) * entry.radiusX, desired.y,
            z + tank.z + Math.sin(next) * entry.radiusZ);
        }
        entry.swimmer.position.lerp(desired, Math.min(1, dt * 2.2));
        entry.swimmer.lookAt(ahead);
        entry.tail.rotation.y = Math.sin(tankTime * 7 + entry.phase) * 0.45;
      }
      const turtleAngle = -tankTime * 0.22;
      turtle.position.set(x + tank.x + Math.cos(turtleAngle) * 0.72,
        1.34 + Math.sin(tankTime * 0.7) * 0.1, z + tank.z + Math.sin(turtleAngle) * 0.36);
      turtle.lookAt(x + tank.x + Math.cos(turtleAngle - 0.1) * 0.72, turtle.position.y,
        z + tank.z + Math.sin(turtleAngle - 0.1) * 0.36);
      flippers.forEach((flipper, i) => {
        flipper.rotation.x = Math.sin(tankTime * 2.4 + (i % 2) * Math.PI) * 0.5;
      });
      jellies.forEach((jelly, i) => {
        jelly.position.y = 1.62 + Math.sin(tankTime * 0.8 + i * 2.1) * 0.13;
        const pulse = 1 + Math.sin(tankTime * 2.2 + i * 2.1) * 0.12;
        jelly.scale.set(pulse, 2 - pulse, pulse);
      });
      seaweed.forEach((blade, i) => {
        blade.rotation.z = Math.sin(tankTime * (0.7 + currents[current] * 0.4) + i) *
          0.08 * currents[current];
      });
      for (let i = 0; i < bubbleCount; i++) {
        bubblePositions[i * 3 + 1] += dt * (0.14 + currents[current] * 0.08) * (feeding ? 2.2 : 1);
        if (bubblePositions[i * 3 + 1] > 1.08) bubblePositions[i * 3 + 1] = 0;
      }
      bubbleGeometry.attributes.position.needsUpdate = true;
      if (feeding) {
        for (let i = 0; i < foodCount; i++) {
          foodPositions[i * 3 + 1] -= dt * 0.16;
          if (foodPositions[i * 3 + 1] < 0) foodPositions[i * 3 + 1] = 0.45;
        }
        foodGeometry.attributes.position.needsUpdate = true;
      }
    });
  }
  // B: a meteor timing game in the north-west corner. One button starts a
  // ten-round game and strikes each round: stop the comet inside the golden
  // arc to score, with accuracy points, a streak bonus, a shrinking target
  // and a faster comet every round. Ten lamps record hits and misses.
  // Connected to a multiplayer room it becomes a versus game instead: the
  // host runs the rounds, everyone strikes once per round, and the highest
  // score after ten rounds wins. Guests send their strike angle to the host,
  // who judges it and broadcasts the scoreboard.
  {
    const game = roomPoint('B', -3.6, -4.35);
    const boardY = 1.62, ringRadius = 0.78, rounds = 10;
    box(game.x, 1.5, game.z, 2.7, 2.35, 0.14, wall);
    box(game.x, 1.5, game.z + 0.09, 2.5, 2.15, 0.04, material(0x14202e));
    box(game.x, 0.32, game.z + 0.45, 2.2, 0.64, 0.8, wood);
    colliders.push({ minX: x + game.x - 1.35, maxX: x + game.x + 1.35,
      minZ: z + game.z - 0.1, maxZ: z + game.z + 0.85, topY: 2.68 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(ringRadius, 0.025, 8, 72), trim);
    ring.position.set(x + game.x, boardY, z + game.z + 0.14);
    group.add(ring);
    for (let i = 0; i < 24; i++) {
      const star = new THREE.Mesh(new THREE.SphereGeometry(0.016, 6, 5),
        new THREE.MeshBasicMaterial({ color: 0xcfe8ff }));
      const starAngle = i * 2.399, radius = 0.25 + (i * 37 % 100) / 100 * 0.85;
      star.position.set(x + game.x + Math.cos(starAngle) * radius,
        boardY + Math.sin(starAngle) * radius * 0.82, z + game.z + 0.12);
      group.add(star);
    }
    const mp = () => host.plugins.get('multiplayer');
    const connected = () => mp()?.isConnected?.() === true;
    const selfId = () => versus ? (mp()?.selfId?.() ?? 'local') : 'local';
    const isHost = () => !connected() || mp().isHost();
    let state = 'idle', versus = false, round = 0, best = 0;
    let angle = 0, targetAngle = Math.PI / 2, flash = 0, roundTime = 0, publishClock = 0;
    let players = ['local'], scores = { local: 0 }, streaks = { local: 0 };
    let struck = [], results = { local: [] }, winner = null;
    const threshold = () => Math.max(0.34 - round * 0.018, 0.17);
    const speed = () => (1.55 + round * 0.24) * (round % 2 ? -1 : 1);
    const targetMaterial = new THREE.MeshBasicMaterial({ color: 0xf5bd68 });
    const perfectMaterial = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
    let targetArc = null, perfectArc = null;
    let drawnTargetAngle = null, drawnThreshold = null;
    const drawTarget = () => {
      const width = threshold();
      if (drawnTargetAngle === targetAngle && drawnThreshold === width) return;
      drawnTargetAngle = targetAngle;
      drawnThreshold = width;
      if (targetArc) {
        group.remove(targetArc);
        targetArc.geometry.dispose();
        group.remove(perfectArc);
        perfectArc.geometry.dispose();
      }
      targetArc = new THREE.Mesh(
        new THREE.TorusGeometry(ringRadius, 0.055, 8, 24, threshold() * 2), targetMaterial);
      targetArc.position.copy(ring.position);
      targetArc.rotation.z = targetAngle - threshold();
      group.add(targetArc);
      // The bright core of the arc is the perfect zone, worth a bonus.
      perfectArc = new THREE.Mesh(
        new THREE.TorusGeometry(ringRadius, 0.075, 8, 16, threshold() * 0.7),
        perfectMaterial);
      perfectArc.position.copy(ring.position);
      perfectArc.rotation.z = targetAngle - threshold() * 0.35;
      group.add(perfectArc);
    };
    drawTarget();
    const cometMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const comet = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), cometMaterial);
    group.add(comet);
    const trail = [];
    for (let i = 0; i < 6; i++) {
      const ghost = new THREE.Mesh(new THREE.SphereGeometry(0.06 - i * 0.008, 10, 8),
        new THREE.MeshBasicMaterial({
          color: 0x75d9e8, transparent: true, opacity: 0.55 - i * 0.08, depthWrite: false
        }));
      group.add(ghost);
      trail.push(ghost);
    }
    const lampMaterials = [];
    for (let i = 0; i < rounds; i++) {
      const lampMaterial = new THREE.MeshBasicMaterial({ color: 0x3a4a56 });
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), lampMaterial);
      lamp.position.set(x + game.x - 1.02 + i * 0.227, 0.52, z + game.z + 0.14);
      group.add(lamp);
      lampMaterials.push(lampMaterial);
    }
    const buttonMaterial = new THREE.MeshBasicMaterial({ color: 0x76c98b });
    box(game.x, 0.72, game.z + 0.45, 0.42, 0.16, 0.42, buttonMaterial);
    const paintLamps = () => {
      const own = results[selfId()] ?? [];
      lampMaterials.forEach((lamp, i) => lamp.color.setHex(
        own[i] === 'perfect' ? 0xffd166
          : own[i] === true ? 0x76c98b : own[i] === false ? 0xe15a5a : 0x3a4a56));
    };
    const newTarget = () => {
      targetAngle = (round * 2.399 + 1.1) % (Math.PI * 2);
      drawTarget();
    };
    const publish = () => {
      if (!versus || !connected() || !isHost()) return;
      hooks.emit('multiplayer:send', 'ai-test-meteor:state', {
        state, round, targetAngle, angle, players, scores, streaks, struck, results, winner
      });
    };
    const startGame = (versusGame) => {
      versus = versusGame;
      players = versus ? [...new Set([selfId(), ...mp().members()])] : ['local'];
      scores = Object.fromEntries(players.map(id => [id, 0]));
      streaks = Object.fromEntries(players.map(id => [id, 0]));
      results = Object.fromEntries(players.map(id => [id, []]));
      struck = [];
      winner = null;
      state = 'playing';
      round = 0;
      roundTime = 0;
      angle = -Math.PI / 2;
      paintLamps();
      buttonMaterial.color.setHex(0xf5bd68);
      newTarget();
      publish();
    };
    const advance = () => {
      round += 1;
      struck = [];
      roundTime = 0;
      if (round >= rounds) {
        state = 'finished';
        const top = Math.max(...players.map(id => scores[id] ?? 0));
        const leaders = players.filter(id => scores[id] === top);
        winner = leaders.length === 1 ? leaders[0] : 'draw';
        best = Math.max(best, scores[selfId()] ?? 0);
        buttonMaterial.color.setHex(0x75d9e8);
      } else {
        newTarget();
      }
      paintLamps();
      publish();
    };
    const judge = (id, atAngle) => {
      if (state !== 'playing' || !players.includes(id) || struck.includes(id)) return;
      const difference = Math.abs(Math.atan2(
        Math.sin(atAngle - targetAngle), Math.cos(atAngle - targetAngle)));
      const hit = difference <= threshold();
      const perfect = difference <= threshold() * 0.35;
      if (hit) {
        streaks[id] += 1;
        scores[id] += Math.round(100 * (1 - difference / threshold())) +
          (streaks[id] - 1) * 15 + (perfect ? 50 : 0);
      } else {
        streaks[id] = 0;
      }
      results[id][round] = perfect ? 'perfect' : hit;
      struck.push(id);
      if (id === selfId()) {
        cometMaterial.color.setHex(perfect ? 0xffd166 : hit ? 0x9be7a8 : 0xff8a8a);
        flash = 0.45;
        paintLamps();
      }
      if (struck.length >= players.length) advance();
      else publish();
    };
    const applyState = (data) => {
      if (!data || !Array.isArray(data.players) || !data.scores) return;
      versus = true;
      state = data.state;
      round = data.round;
      targetAngle = data.targetAngle;
      players = data.players;
      scores = data.scores;
      streaks = data.streaks ?? {};
      struck = data.struck ?? [];
      results = data.results ?? {};
      winner = data.winner ?? null;
      const drift = Math.abs(Math.atan2(Math.sin(data.angle - angle), Math.cos(data.angle - angle)));
      if (drift > 0.35) angle = data.angle;
      if (state === 'finished') best = Math.max(best, scores[selfId()] ?? 0);
      buttonMaterial.color.setHex(state === 'playing' ? 0xf5bd68 : 0x75d9e8);
      drawTarget();
      paintLamps();
    };
    hooks.on('multiplayer:event', (name, data, { id }) => {
      if (!connected()) return;
      if (isHost()) {
        if (!mp().members().includes(id)) return;
        if (name === 'ai-test-meteor:start' && state !== 'playing') startGame(true);
        if (name === 'ai-test-meteor:strike' && data?.round === round &&
          Number.isFinite(data.angle)) judge(id, data.angle);
      } else if (id === mp().hostId() && name === 'ai-test-meteor:state') {
        applyState(data);
      }
    });
    const leader = () => players.reduce((top, id) =>
      (scores[id] ?? 0) > (scores[top] ?? 0) ? id : top, players[0]);
    const label = (id) => id === 'draw' ? text('meteor.draw')
      : mp()?.memberLabel?.(id) ?? id;
    exhibit('ai-test-meteor-strike', () => ({
      target: { x: x + game.x, z: z + game.z + 1.45 }, reach: 0.75,
      name: state === 'playing'
        ? versus
          ? text('meteor.versus', {
            round: round + 1, score: scores[selfId()] ?? 0,
            leader: label(leader()), leaderScore: scores[leader()] ?? 0
          })
          : text('meteor.playing', {
            round: round + 1, score: scores.local, streak: streaks.local
          })
        : state === 'finished'
          ? versus
            ? text('meteor.versusFinished', {
              score: scores[selfId()] ?? 0, winner: label(winner)
            })
            : text('meteor.finished', { score: scores.local, best })
          : connected()
            ? text('meteor.versusIdle', { players: mp().members().length + 1 })
            : text('meteor.idle', { best }),
      verb: text(state === 'playing' ? 'meteor.strike'
        : connected() ? 'meteor.startVersus'
          : state === 'finished' ? 'meteor.again' : 'meteor.start'),
      run: () => {
        if (state === 'playing') {
          if (versus && connected() && !isHost()) {
            if (!struck.includes(selfId())) {
              struck.push(selfId());
              hooks.emit('multiplayer:send', 'ai-test-meteor:strike', { round, angle });
            }
          } else {
            judge(selfId(), angle);
          }
        } else if (connected()) {
          if (isHost()) startGame(true);
          else hooks.emit('multiplayer:send', 'ai-test-meteor:start', {});
        } else {
          startGame(false);
        }
      }
    }));
    hooks.on('frame', dt => {
      // A disconnected match must not block the next local game.
      if (versus && !connected()) {
        versus = false;
        state = 'idle';
        players = ['local'];
        scores = { local: 0 };
        streaks = { local: 0 };
        results = { local: [] };
        struck = [];
        winner = null;
        round = 0;
        roundTime = 0;
        buttonMaterial.color.setHex(0x76c98b);
        paintLamps();
        drawTarget();
      }
      // Keep the host's match clock running even outside the gallery.
      if (!group.visible && !(versus && connected() && isHost() && state === 'playing')) return;
      const currentSpeed = state === 'playing' ? speed() : 0.45;
      angle += dt * currentSpeed;
      if (flash > 0) {
        flash -= dt;
        if (flash <= 0) cometMaterial.color.setHex(0xffffff);
      }
      if (state === 'playing' && versus && connected() && isHost()) {
        roundTime += dt;
        publishClock += dt;
        if (publishClock >= 0.25) {
          publishClock = 0;
          publish();
        }
        // Two full laps without striking counts as a miss, so a round
        // never waits forever on one player.
        if (roundTime > Math.PI * 4 / Math.abs(speed())) {
          for (const id of players) {
            if (!struck.includes(id)) {
              streaks[id] = 0;
              results[id][round] = false;
              struck.push(id);
            }
          }
          advance();
        }
      }
      if (!group.visible) return;
      comet.position.set(x + game.x + Math.cos(angle) * ringRadius,
        boardY + Math.sin(angle) * ringRadius, z + game.z + 0.18);
      comet.scale.setScalar(1 + Math.max(flash, 0) * 0.9);
      trail.forEach((ghost, i) => {
        const behind = angle - Math.sign(currentSpeed) * (i + 1) * 0.09;
        ghost.position.set(x + game.x + Math.cos(behind) * ringRadius,
          boardY + Math.sin(behind) * ringRadius, z + game.z + 0.16);
      });
      targetMaterial.color.setHex(state === 'playing' ? 0xf5bd68 : 0x8a7648);
    });
  }
  // G: a quiet star atlas on the east wall, opposite the garden approach.
  // The curves are a stylised orbital artwork, not an astronomical map.
  {
    const atlas = roomPoint('G', 5.78, 0);
    const texture = canvasTexture(768, 512, (ctx, w, h) => {
      ctx.fillStyle = '#101e2d';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#526a72';
      ctx.lineWidth = 3;
      ctx.strokeRect(12, 12, w - 24, h - 24);
      ctx.save();
      ctx.translate(w / 2, h / 2 - 12);
      for (let i = 0; i < 7; i++) {
        ctx.strokeStyle = i % 2 ? '#527c91' : '#a18c65';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(0, 0, 90 + i * 34, 30 + i * 13, i * Math.PI / 7, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (let i = 0; i < 65; i++) {
        const angle = i * 2.399963;
        const radius = 20 + Math.sqrt(i / 65) * 205;
        ctx.fillStyle = i % 5 === 0 ? '#f5dc75' : '#cfe8ff';
        ctx.beginPath();
        ctx.arc(Math.cos(angle) * radius, Math.sin(angle) * radius * 0.76, i % 5 === 0 ? 4 : 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      ctx.fillStyle = '#cfe8ff';
      ctx.font = '24px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('ORBITAL ATLAS  /  by GPT', w / 2, h - 30);
    });
    box(atlas.x + 0.07, 1.55, atlas.z, 0.12, 1.65, 2.45, frame);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(2.34, 1.56),
      new THREE.MeshBasicMaterial({ map: texture }));
    panel.position.set(x + atlas.x - 0.01, 1.55, z + atlas.z);
    panel.rotation.y = -Math.PI / 2;
    group.add(panel);
  }
  // A gallery directory above each doorway identifies the destination on both sides.
  // The map uses the same room grid as the physical layout.
  const directoryGeometry = new THREE.PlaneGeometry(1.55, 0.42);
  const directoryMaterials = new Map();
  const directory = (id, dx, dz, yaw) => {
    if (!directoryMaterials.has(id)) {
      const texture = canvasTexture(620, 168, (ctx, w, h) => {
        ctx.fillStyle = '#172932';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#d5e9e9';
        ctx.font = 'bold 76px sans-serif';
        ctx.textBaseline = 'middle';
        ctx.fillText(id, 28, h / 2);
        ctx.font = '26px sans-serif';
        ctx.fillText('GALLERY', 105, h / 2);
        for (let i = 0; i < 8; i++) {
          const px = 390 + Math.floor(i / 4) * 76;
          const py = 12 + (i % 4) * 37;
          ctx.fillStyle = 'ABCDEFGH'[i] === id ? '#eac77b' : '#526a72';
          ctx.fillRect(px, py, 68, 31);
          ctx.fillStyle = '#172932';
          ctx.font = 'bold 22px sans-serif';
          ctx.fillText('ABCDEFGH'[i], px + 25, py + 16);
        }
      });
      directoryMaterials.set(id, new THREE.MeshBasicMaterial({ map: texture }));
    }
    const sign = new THREE.Mesh(directoryGeometry, directoryMaterials.get(id));
    sign.position.set(x + dx, 2.76, z + dz);
    sign.rotation.y = yaw;
    group.add(sign);
  };
  for (let row = 0; row < 4; row++) {
    const openingZ = -12 * row + (row < 2 ? 3.8 : 0);
    directory('EFGH'[row], 5.85, openingZ, -Math.PI / 2);
    directory('ABCD'[row], 6.15, openingZ, Math.PI / 2);
  }
  for (let row = 0; row < 3; row++) {
    const boundaryZ = -6 - row * 12;
    for (const [centerX, ids] of [[0, 'ABCD'], [12, 'EFGH']]) {
      directory(ids[row + 1], centerX, boundaryZ + 0.15, 0);
      directory(ids[row], centerX, boundaryZ - 0.15, Math.PI);
    }
  }
  // Shared GPT credit material; each plaque is placed on its exhibit or nearby wall.
  const gptCredit = new THREE.MeshBasicMaterial({
    map: canvasTexture(384, 128, (ctx, w, h) => {
      ctx.fillStyle = '#20313b';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#8ab8c1';
      ctx.lineWidth = 5;
      ctx.strokeRect(5, 5, w - 10, h - 10);
      ctx.fillStyle = '#e7f5f5';
      ctx.font = 'bold 54px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('by GPT', w / 2, h / 2);
    })
  });
  const creditGeometry = new THREE.PlaneGeometry(0.66, 0.22);
  const credit = (dx, y, dz, yaw = 0) => {
    const plaque = new THREE.Mesh(creditGeometry, gptCredit);
    plaque.position.set(x + dx, y, z + dz);
    plaque.rotation.y = yaw;
    group.add(plaque);
  };
  credit(diaryX, 0.75, diaryZ + 0.435);
  credit(nurseryX, 0.45, nurseryZ + 0.56);
  credit(0, 0.35, 0.71);
  credit(0, 0.82, -41.78);
  credit(pendulumX, 2.76, pendulumZ + 0.07);
  credit(waveX, 0.78, waveZ - 0.09, Math.PI);
  credit(-5.75, 0.62, drawingZ, Math.PI / 2);
  credit(5.75, 0.62, 1.2, -Math.PI / 2);
  credit(fieldX, 0.85, fieldZ + 0.09);
  credit(reliefX, 0.85, -5.77);
  credit(aliasX - 0.1, 0.55, aliasZ, -Math.PI / 2);
  credit(tapestryX, 0.55, tapestryZ - 0.1, Math.PI);
  for (const [id, dx, dz, y, front] of [
    ['H', 3.4, -3.4, 0.45, 1.21],
    ['G', 3.5, -3.5, 0.15, 1.51],
    ['F', 3.5, -3.5, 0.45, 0.71],
    ['E', 3.4, -3.4, 0.35, 1.11]
  ]) {
    const point = roomPoint(id, dx, dz);
    credit(point.x, y, point.z + front);
  }
  {
    const alcove = roomPoint('C', -4.5, 0);
    credit(alcove.x - 0.15, 2.55, alcove.z + 1.61);
  }
  // Nameplates on the exhibits Muse built: globe browser, weather dome,
  // dream aquarium and meteor strike.
  nameplate(-5.76, 0.52, roomPoint('D').z, Math.PI / 2);
  {
    const dome = roomPoint('C', 3.6, -3.6);
    nameplate(dome.x, 0.4, dome.z + 1.32);
    const tank = roomPoint('B', 3.6, -3.6);
    nameplate(tank.x, 0.4, tank.z + 0.87);
    const game = roomPoint('B', -3.6, -4.35);
    nameplate(game.x, 0.34, game.z + 0.87);
  }
  host.registries.register('area', AI_TEST_AREA, { group, bounds: AI_TEST_BOUNDS, colliders: () => colliders, supports: () => colliders });
  const gateApi = host.plugins.get('portal-gate');
  const portal = host.plugins.get('portal');
  const note = t('sample.portal.to');
  const entrance = gateApi.create({ color: 0x22d3ee, view: 'ai-test-room/portal-view', sign: { name: t('sample.portal.aiTest'), note } });
  entrance.position.set(AI_TEST_GATE.x, 0, AI_TEST_GATE.z);
  entrance.rotation.y = GATE.yaw;
  gardenGroup.add(entrance);
  const exit = gateApi.create({ color: 0x38bdf8, view: 'garden/portal-view', sign: { name: t('sample.portal.garden'), note } });
  exit.position.set(x, 0, z + 5);
  exit.rotation.y = Math.PI;
  group.add(exit);
  portal.add({ id: 'to-ai-test-room', areas: ['garden', AI_TEST_AREA], anchor: entrance,
    reach: 0.5, auto, teleport: true, name: t('sample.portal.aiTest'),
    destination: () => ({ x, z: z + 3.8 }), facing: () => Math.PI });
  portal.add({ id: 'ai-test-room-to-garden', areas: [AI_TEST_AREA, 'garden'], anchor: exit,
    reach: 0.5, auto, teleport: true, name: t('sample.portal.garden'),
    destination: () => ({ x: GARDEN.x + OUTSIDE.x, z: GARDEN.z + OUTSIDE.z }), facing: () => GATE.yaw });
}
