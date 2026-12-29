import * as THREE from 'three';
import { roomPoint } from './layout.js';

export function installCommonExhibits({ x, z, group, box, material, canvasTexture, exhibit, hooks, text, wall, wood, frame, colliders, partitions, credit, shared }) {
  // A small story corner: visitors turn the pages of a stranded explorer's diary.
  const { x: diaryX, z: diaryZ } = roomPoint('B', -4.5, 0);
  const diaryPages = 3;
  let diaryPage = 0;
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
      const entries = [
        ['DAY 01', 'The ridge is silent.', 'I followed the river', 'until the snow began.', 'A light below the pass', 'looks like shelter.'],
        ['DAY 02', 'My compass turns', 'toward the valley.', 'The stars disagree.', 'I marked the bearing', 'before dawn.'],
        ['DAY 03', 'Found an empty cabin.', 'Someone left a lamp.', 'I will keep it lit', 'for the next traveler.', 'Leave this book here.']
      ];
      ctx.font = 'bold 17px serif';
      ctx.fillText(entries[page][0], 28, 75);
      ctx.font = '16px serif';
      entries[page].slice(1).forEach((line, i) => {
        ctx.fillText(line, 28, 101 + i * 22);
      });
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
  // A standing facsimile lets visitors read the tiny book without crouching.
  // It shares the page texture and state with the physical diary.
  const diaryFace = new THREE.MeshStandardMaterial({ map: diaryIllustrations[0], roughness: 0.95 });
  const readingPanel = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 0.56), diaryFace);
  readingPanel.rotation.y = Math.PI / 2;
  readingPanel.position.set(x + diaryX - 0.68, 1.47, z + diaryZ);
  group.add(readingPanel);
  box(diaryX - 0.71, 1.47, diaryZ, 0.045, 0.62, 1.18, frame);
  box(diaryX - 0.71, 1.02, diaryZ, 0.06, 0.34, 0.06, frame);
  const diarySpread = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.35), diaryFace);
  diarySpread.rotation.x = -Math.PI / 2;
  diarySpread.position.set(x + diaryX, 0.85, z + diaryZ);
  group.add(diarySpread);
  const applyDiaryPage = page => {
    diaryPage = page;
    diaryFace.map = diaryIllustrations[diaryPage];
  };
  shared?.bind('diary', state => applyDiaryPage(state.page));
  exhibit('ai-test-explorer-diary', () => ({
    target: { x: x + diaryX + 0.95, z: z + diaryZ }, reach: 0.85,
    name: text('diary.' + (diaryPage + 1)), verb: text('diary.turn'),
    run: () => shared ? shared.cycle('diary', 'page')
      : applyDiaryPage((diaryPage + 1) % diaryPages)
  }));
  // A central sculpture leaves the entrance and circulation routes clear.
  box(0, 0.35, 0, 1.4, 0.7, 1.4, wall);
  const sculpture = new THREE.Mesh(new THREE.IcosahedronGeometry(0.65, 0),
    new THREE.MeshStandardMaterial({ color: 0x7dd3fc, metalness: 0.5, roughness: 0.25, emissive: 0x164e63 }));
  sculpture.position.set(x, 1.5, z);
  group.add(sculpture);
  colliders.push({ minX: x - 0.7, maxX: x + 0.7, minZ: z - 0.7, maxZ: z + 0.7, topY: 0.7 });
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
  const applyLamp = on => {
    readingLampOn = on;
    readingLight.intensity = on ? 1.8 : 0;
    lampShade.emissiveIntensity = on ? 0.65 : 0;
  };
  shared?.bind('reading-lamp', state => applyLamp(state.on));
  exhibit('ai-test-reading-lamp', () => ({
    target: lampTarget, reach: 0.65,
    name: text('lamp'), verb: text(readingLampOn ? 'lamp.off' : 'lamp.on'),
    run: () => shared ? shared.toggle('reading-lamp', 'on') : applyLamp(!readingLampOn)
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
  // Fallen seeds form a small visual record of the last four harvests.
  const seedGeometry = new THREE.SphereGeometry(0.045, 8, 6);
  const seedArchive = Array.from({ length: 4 }, (_, i) => {
    const seed = new THREE.Mesh(seedGeometry, material(0xf2b65c));
    seed.position.set(x + nurseryX + (i - 1.5) * 0.19, 0.77, z + nurseryZ + 0.43);
    seed.scale.set(1, 0.65, 1.35);
    seed.visible = false;
    group.add(seed);
    return seed;
  });
  box(nurseryX, 0.725, nurseryZ + 0.43, 0.82, 0.05, 0.19, frame);
  // Numbered archive slots make the harvest record identifiable at a glance.
  const archiveLabel = canvasTexture(512, 128, (ctx, w, h) => {
    ctx.fillStyle = '#182b38';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f0dfb9';
    ctx.font = 'bold 30px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SEED ARCHIVE', w / 2, 38);
    ctx.font = '24px sans-serif';
    for (let i = 0; i < 4; i++) ctx.fillText(String(i + 1), (i + 0.5) * w / 4, 100);
  });
  const archiveSign = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 0.205),
    new THREE.MeshBasicMaterial({ map: archiveLabel, side: THREE.DoubleSide }));
  // On the front of the stand, below the seeds; on the top it would sit under the pot.
  archiveSign.position.set(x + nurseryX, 0.56, z + nurseryZ + 0.555);
  group.add(archiveSign);
  let harvestCount = 0;
  // A harvest leaves a seed for the next visitor; successive blooms vary in colour.
  const bloomColors = [0xf2b65c, 0xd88ebc, 0x9ac7ed, 0xf1e2a4];
  let generation = 0;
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
      else if (growth >= 1) {
        growth = 0;
        watered = false;
        const seed = seedArchive[harvestCount % seedArchive.length];
        seed.material.color.setHex(bloomColors[generation]);
        seed.visible = true;
        harvestCount++;
        generation = (generation + 1) % bloomColors.length;
        petal.color.setHex(bloomColors[generation]);
      }
      else watered = true;
      updatePlant();
    }
  }));
  hooks.on('frame', dt => {
    if (!group.visible || !watered || growth >= 1) return;
    growth = Math.min(1, growth + dt / 12);
    updatePlant();
  }, { active: () => group.visible && watered && growth < 1 });
  colliders.push({ minX: x + nurseryX - 0.75, maxX: x + nurseryX + 0.75,
    minZ: z + nurseryZ - 0.55, maxZ: z + nurseryZ + 0.55, topY: 0.7 });
  colliders.push(...partitions);
  // Two wall-side workstations leave the central sculpture and portal aisle free.
  const worktop = material(0x708b9b);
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
  credit(diaryX, 0.75, diaryZ + 0.435);
  credit(nurseryX, 0.3, nurseryZ + 0.56);
  credit(0, 0.35, 0.71);
  return { sculpture, display };
}
