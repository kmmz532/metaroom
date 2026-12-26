import * as THREE from 'three';
import { EntityObject } from 'metaroom/world/entity/entity-object.js';
import { roomPoint } from './layout.js';

// あけましてクリスマスツリー (room A, north-west): one big seasonal tree
// that serves Christmas and New Year at once. Mikan and kagami-mochi hang
// beside baubles and candy canes, a shimenawa ring circles the trunk, and
// kadomatsu flank the carpet. Opening the golden present draws an omikuji
// fortune (大吉 triggers fireworks); collecting every tier turns the tree
// golden. Light mode, snowfall, fortunes, the bell and wishes are shared entity
// state; each screen plays the effects of the changes it witnesses.
const FORTUNES = [
  { id: 'daikichi', weight: 12, color: '#e8b93c' },
  { id: 'chukichi', weight: 22, color: '#e85d75' },
  { id: 'shokichi', weight: 24, color: '#4da3ff' },
  { id: 'kichi', weight: 24, color: '#53c98b' },
  { id: 'suekichi', weight: 12, color: '#9b8cf2' },
  { id: 'kyo', weight: 6, color: '#8a94a6' }
];
const CATEGORIES = ['wish', 'work', 'love', 'health', 'money'];
const GRADES = ['◎', '○', '△', '×'];
const LIGHT_MODES = 4;
const BELL_GOAL = 108;
const MAX_VISIBLE_EMA = 24;
const OPENING_SECONDS = 3.2;

export function isValidFortune(fortune) {
  return Boolean(fortune && FORTUNES.some(entry => entry.id === fortune.id)
    && Array.isArray(fortune.grades) && fortune.grades.length === CATEGORIES.length
    && fortune.grades.every(grade => GRADES.includes(grade))
    && Number.isInteger(fortune.luckyItem) && fortune.luckyItem >= 0 && fortune.luckyItem < 6
    && Number.isInteger(fortune.luckyColor) && fortune.luckyColor >= 0 && fortune.luckyColor < 6
    && Number.isInteger(fortune.message) && fortune.message >= 0 && fortune.message < 4);
}

export function normalizeCollection(saved) {
  const drawn = Number.isSafeInteger(saved?.drawn) && saved.drawn >= 0 ? saved.drawn : 0;
  const daikichi = Number.isSafeInteger(saved?.daikichi) && saved.daikichi >= 0
    ? Math.min(saved.daikichi, drawn) : 0;
  const tiers = Array.isArray(saved?.tiers)
    ? FORTUNES.map(({ id }) => id).filter(id => saved.tiers.includes(id))
    : [];
  return { drawn, daikichi, tiers };
}

export function getSeasonCountdown(now = new Date()) {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const until = (month, day) => {
    let target = Date.UTC(now.getFullYear(), month - 1, day);
    if (target < today) target = Date.UTC(now.getFullYear() + 1, month - 1, day);
    return Math.round((target - today) / 86400000);
  };
  return { christmas: until(12, 25), newYear: until(1, 1) };
}

export function drawFortune(random = Math.random) {
  const total = FORTUNES.reduce((sum, fortune) => sum + fortune.weight, 0);
  let roll = random() * total;
  let fortune = FORTUNES[FORTUNES.length - 1];
  for (const candidate of FORTUNES) {
    roll -= candidate.weight;
    if (roll < 0) { fortune = candidate; break; }
  }
  // Better fortunes skew the category grades up; 凶 can still hold a ◎.
  const luck = (FORTUNES.length - FORTUNES.indexOf(fortune)) / FORTUNES.length;
  const grades = CATEGORIES.map(() => {
    const value = random() * 0.75 + luck * 0.45;
    return GRADES[value > 0.82 ? 0 : value > 0.55 ? 1 : value > 0.3 ? 2 : 3];
  });
  return {
    id: fortune.id,
    grades,
    luckyItem: Math.floor(random() * 6),
    luckyColor: Math.floor(random() * 6),
    message: Math.floor(random() * 4)
  };
}

// What visitors did at the tree. The times tell a fresh change from one that a late joiner receives.
export class TreeVisits extends EntityObject {
  static state = { fortune: null, drawn: 0, drawnAt: 0, bell: 0, rungAt: 0, wishes: [], wished: 0 };
  static actions = {
    draw: { reach: Infinity },
    ring: { reach: Infinity },
    wish: { accepts: index => Number.isInteger(index) && index >= 0 && index < 6, reach: Infinity }
  };
  draw() {
    const { state, world } = this;
    if (state.drawn && world.time - state.drawnAt < OPENING_SECONDS) return;
    // secretRandom makes every guest wait for the host's result instead of showing a guess first
    state.fortune = drawFortune(() => world.secretRandom());
    state.drawn++;
    state.drawnAt = world.time;
  }
  ring() {
    this.state.bell = this.state.bell >= BELL_GOAL ? 1 : this.state.bell + 1;
    this.state.rungAt = this.world.time;
  }
  wish(_player, index) {
    this.state.wishes = [...this.state.wishes, index].slice(-MAX_VISIBLE_EMA);
    this.state.wished++;
  }
}

export function installNewYearTree({ host, x, z, group, box, material, canvasTexture, exhibit, hooks, text, colliders, nameplate, shared, entities, isNearby }) {
  // Room J is intentionally reserved for the tree; room A already hosts the tidal orrery.
  const spot = roomPoint('J', -3.7, -3.5);
  const bx = x + spot.x, bz = z + spot.z;
  const tone = (frequency, duration = 0.25, gain = 0.07, type = 'sine') =>
    host.plugins.get('audio')?.playTone?.({ frequency, duration, gain, type });

  const tree = new THREE.Group();
  tree.position.set(bx, 0, bz);
  group.add(tree);
  const add = (mesh, px, py, pz) => { mesh.position.set(px, py, pz); tree.add(mesh); return mesh; };
  const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.65, ...extra });

  // Red carpet, gold ring and a low wooden stand.
  const carpet = add(new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.15, 0.04, 40), std(0x9e2434, { roughness: 0.95 })), 0, 0.02, 0);
  carpet.receiveShadow = true;
  add(new THREE.Mesh(new THREE.TorusGeometry(2.15, 0.035, 8, 48), std(0xd9a441, { metalness: 0.7, roughness: 0.3 })), 0, 0.045, 0)
    .rotation.x = Math.PI / 2;
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.78, 0.34, 10), std(0x6e4a2f)), 0, 0.17, 0);
  add(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.9, 10), std(0x5a3d26)), 0, 0.75, 0);
  colliders.push({ minX: bx - 0.85, maxX: bx + 0.85, minZ: bz - 0.85, maxZ: bz + 0.85, topY: 0.4 });
  nameplate?.(spot.x + 1.85, 0.55, spot.z + 1.55, -0.5);

  // Five foliage tiers with snow dusting on top of each.
  const tiers = [
    { radius: 1.55, height: 1.5, y: 1.55 }, { radius: 1.28, height: 1.35, y: 2.25 },
    { radius: 1.0, height: 1.2, y: 2.9 }, { radius: 0.72, height: 1.05, y: 3.5 },
    { radius: 0.45, height: 0.9, y: 4.05 }
  ];
  const foliageMats = [std(0x1d5c3a), std(0x23704a), std(0x1a5233)];
  const snowMat = std(0xf4f8ff, { roughness: 0.9 });
  tiers.forEach((tier, i) => {
    const cone = add(new THREE.Mesh(new THREE.ConeGeometry(tier.radius, tier.height, 22), foliageMats[i % 3]), 0, tier.y, 0);
    cone.castShadow = true;
    add(new THREE.Mesh(new THREE.ConeGeometry(tier.radius * 0.72, tier.height * 0.55, 22), snowMat), 0, tier.y + tier.height * 0.24, 0);
  });
  const radiusAt = y => {
    for (const tier of tiers) {
      const bottom = tier.y - tier.height / 2, top = tier.y + tier.height / 2;
      if (y >= bottom && y <= top) return tier.radius * (top - y) / tier.height + 0.06;
    }
    return 0.2;
  };

  // Gold garland spiralling up the tree.
  const helix = [];
  for (let i = 0; i <= 220; i++) {
    const t = i / 220, y = 1.05 + t * 3.35, angle = t * Math.PI * 9;
    const r = radiusAt(y) + 0.03;
    helix.push(new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r));
  }
  add(new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(helix), 220, 0.022, 6),
    std(0xd9a441, { metalness: 0.75, roughness: 0.25 })), 0, 0, 0);

  // Spiral lights (instanced); colour mode recolours the instances.
  const LIGHT_COUNT = 190;
  const lights = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.045, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xffffff }), LIGHT_COUNT);
  const lightSpots = [];
  const dummy = new THREE.Object3D();
  for (let i = 0; i < LIGHT_COUNT; i++) {
    const t = i / LIGHT_COUNT, y = 1.0 + t * 3.45, angle = t * Math.PI * 11 + 0.6;
    const r = radiusAt(y) + 0.07;
    lightSpots.push({ x: Math.cos(angle) * r, y, z: Math.sin(angle) * r, phase: i * 0.37 });
    dummy.position.set(lightSpots[i].x, y, lightSpots[i].z);
    dummy.updateMatrix();
    lights.setMatrixAt(i, dummy.matrix);
  }
  tree.add(lights);
  const warmLight = new THREE.PointLight(0xffc987, 14, 7, 2);
  warmLight.position.set(0, 2.6, 0.6);
  tree.add(warmLight);

  // Ornaments: baubles, mikan, mini mochi — all instanced on the tiers.
  const scatter = (count, yMin, yMax) => Array.from({ length: count }, (_, i) => {
    const y = yMin + (yMax - yMin) * ((i * 0.618) % 1);
    const angle = i * 2.39996;
    const r = radiusAt(y) + 0.05;
    return { x: Math.cos(angle) * r, y, z: Math.sin(angle) * r, angle };
  });
  const baubleColors = [0xe23b4e, 0xf2c14e, 0x4da3ff, 0x53c98b, 0xf6f0e6, 0x9b8cf2];
  const baubles = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.085, 14, 12),
    std(0xffffff, { metalness: 0.55, roughness: 0.25 }), 64);
  scatter(64, 1.15, 4.2).forEach((p, i) => {
    dummy.position.set(p.x, p.y, p.z); dummy.scale.setScalar(0.8 + (i % 4) * 0.16);
    dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
    baubles.setMatrixAt(i, dummy.matrix);
    baubles.setColorAt(i, new THREE.Color(baubleColors[i % baubleColors.length]));
  });
  dummy.scale.setScalar(1);
  tree.add(baubles);

  const mikanSpots = scatter(26, 1.2, 4.0);
  const mikan = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.095, 14, 12), std(0xf07d18, { roughness: 0.55 }), mikanSpots.length);
  const mikanLeaves = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.05, 0.09, 8), std(0x2e7d46), mikanSpots.length);
  mikanSpots.forEach((p, i) => {
    dummy.position.set(p.x, p.y, p.z); dummy.scale.set(1, 0.88, 1); dummy.rotation.set(0, p.angle, 0);
    dummy.updateMatrix(); mikan.setMatrixAt(i, dummy.matrix);
    dummy.position.y += 0.1; dummy.scale.setScalar(1); dummy.updateMatrix();
    mikanLeaves.setMatrixAt(i, dummy.matrix);
  });
  dummy.scale.setScalar(1);
  tree.add(mikan, mikanLeaves);

  const mochiSpots = scatter(20, 1.3, 3.9);
  const mochi = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.1, 14, 12), std(0xfdfaf2, { roughness: 0.85 }), mochiSpots.length);
  mochiSpots.forEach((p, i) => {
    dummy.position.set(p.x, p.y, p.z); dummy.scale.set(1.15, 0.62, 1.15); dummy.rotation.set(0, p.angle, 0);
    dummy.updateMatrix(); mochi.setMatrixAt(i, dummy.matrix);
  });
  dummy.scale.setScalar(1);
  tree.add(mochi);

  // Candy canes, gold bells, daruma and ema plaques, hung by hand.
  const caneRed = std(0xd92b3a), caneWhite = std(0xffffff);
  scatter(10, 1.4, 3.6).forEach((p, i) => {
    const cane = new THREE.Group();
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.34, 8), i % 2 ? caneRed : caneWhite);
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.028, 8, 14, Math.PI), i % 2 ? caneWhite : caneRed);
    hook.position.y = 0.17;
    cane.add(stick, hook);
    cane.position.set(p.x, p.y, p.z);
    cane.rotation.y = -p.angle;
    tree.add(cane);
  });
  scatter(12, 1.5, 4.1).forEach(p => {
    const bell = add(new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.13, 12),
      std(0xe8b93c, { metalness: 0.8, roughness: 0.2 })), p.x, p.y, p.z);
    bell.rotation.z = 0.18;
  });
  const darumaAt = (px, py, pz, scale = 1) => {
    const daruma = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.16, 18, 14), std(0xc1272d));
    body.scale.y = 0.92;
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 12), std(0xf6e3c8));
    face.position.set(0, 0.02, 0.085); face.scale.set(1, 0.9, 0.55);
    daruma.add(body, face);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), std(0xffffff));
      eye.position.set(side * 0.045, 0.05, 0.155);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), std(0x1a1a1a));
      pupil.position.set(side * 0.045, 0.05, 0.18);
      daruma.add(eye, pupil);
    }
    daruma.position.set(px, py, pz);
    daruma.scale.setScalar(scale);
    tree.add(daruma);
    return daruma;
  };
  darumaAt(1.25, 0.2, 1.35, 1.25);
  darumaAt(-1.35, 0.16, 1.15, 1);
  scatter(5, 1.8, 3.4).forEach(p => darumaAt(p.x, p.y, p.z, 0.55).rotation.y = -p.angle + Math.PI / 2);

  // Ema wish plaques: a fixed set plus ones visitors add.
  const emaTexture = wish => canvasTexture(128, 112, (ctx, w, h) => {
    ctx.fillStyle = '#e8cf9f'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#a97c3f'; ctx.lineWidth = 6; ctx.strokeRect(3, 3, w - 6, h - 6);
    ctx.fillStyle = '#7a2e22'; ctx.font = 'bold 30px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(wish, w / 2, h / 2 + 8, w - 16);
    ctx.fillStyle = '#c1272d'; ctx.beginPath(); ctx.arc(w / 2, 18, 7, 0, Math.PI * 2); ctx.fill();
  });
  const emaGroup = new THREE.Group();
  tree.add(emaGroup);
  const emaShape = new THREE.Shape();
  emaShape.moveTo(-0.14, -0.12); emaShape.lineTo(0.14, -0.12); emaShape.lineTo(0.14, 0.05);
  emaShape.lineTo(0, 0.15); emaShape.lineTo(-0.14, 0.05); emaShape.closePath();
  const emaGeometry = new THREE.ExtrudeGeometry(emaShape, { depth: 0.025, bevelEnabled: false });
  let wishCount = 0;
  const addEma = wishIndex => {
    if (!Number.isInteger(wishIndex) || wishIndex < 0 || wishIndex >= 6) return null;
    if (emaGroup.children.length >= MAX_VISIBLE_EMA) {
      const oldest = emaGroup.children[0];
      emaGroup.remove(oldest);
      oldest.material.forEach(entry => {
        entry.map?.dispose();
        entry.dispose();
      });
    }
    const index = wishCount++;
    const angle = 0.7 + index * 0.83;
    const y = 1.35 + (index % 5) * 0.52;
    const r = radiusAt(y) + 0.16;
    const plaque = new THREE.Mesh(emaGeometry, [
      std(0xe8cf9f), new THREE.MeshBasicMaterial({ map: emaTexture(text('newYearTree.wish.' + (wishIndex % 6))) })
    ]);
    plaque.position.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
    plaque.rotation.y = -angle + Math.PI / 2;
    emaGroup.add(plaque);
    return plaque;
  };
  for (let i = 0; i < 6; i++) addEma(i);

  // Shimenawa ring with paper shide around the trunk.
  const rope = add(new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.075, 10, 36), std(0xc9a86a, { roughness: 0.95 })), 0, 1.02, 0);
  rope.rotation.x = Math.PI / 2;
  const shideMat = std(0xffffff, { side: THREE.DoubleSide });
  for (let i = 0; i < 8; i++) {
    const angle = i / 8 * Math.PI * 2;
    const shide = add(new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.3), shideMat),
      Math.cos(angle) * 0.52, 0.82, Math.sin(angle) * 0.52);
    shide.rotation.y = -angle + Math.PI / 2;
    shide.rotation.z = 0.35;
  }

  // Glowing star on top.
  const starShape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.13 : 0.32, a = i / 10 * Math.PI * 2 - Math.PI / 2;
    const px = Math.cos(a) * r, py = Math.sin(a) * r;
    if (i === 0) starShape.moveTo(px, py); else starShape.lineTo(px, py);
  }
  starShape.closePath();
  const star = add(new THREE.Mesh(
    new THREE.ExtrudeGeometry(starShape, { depth: 0.09, bevelEnabled: false }),
    std(0xffd95e, { emissive: 0xffb52e, emissiveIntensity: 1.6, metalness: 0.4, roughness: 0.3 })), 0, 4.72, -0.045);

  // Banner board in front, with the season countdown painted on it.
  const bannerCanvas = document.createElement('canvas');
  bannerCanvas.width = 1024; bannerCanvas.height = 256;
  const bannerTexture = new THREE.CanvasTexture(bannerCanvas);
  bannerTexture.colorSpace = THREE.SRGBColorSpace;
  const drawBanner = () => {
    const ctx = bannerCanvas.getContext('2d');
    ctx.fillStyle = '#7a1f2b'; ctx.fillRect(0, 0, 1024, 256);
    ctx.strokeStyle = '#e8b93c'; ctx.lineWidth = 10; ctx.strokeRect(14, 14, 996, 228);
    ctx.fillStyle = '#fff6e0'; ctx.textAlign = 'center';
    ctx.font = 'bold 92px sans-serif';
    ctx.fillText(text('newYearTree.title'), 512, 118, 960);
    ctx.font = 'bold 44px sans-serif'; ctx.fillStyle = '#ffd95e';
    ctx.fillText(text('newYearTree.countdown', getSeasonCountdown()), 512, 196, 960);
    bannerTexture.needsUpdate = true;
  };
  drawBanner();
  const banner = add(new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.62, 0.07),
    [std(0x5a3d26), std(0x5a3d26), std(0x5a3d26), std(0x5a3d26),
      new THREE.MeshBasicMaterial({ map: bannerTexture }), std(0x5a3d26)]), 0, 0.62, 1.95);
  banner.rotation.x = -0.08;
  for (const side of [-1, 1])
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.62, 8), std(0x5a3d26)), side * 1.05, 0.31, 1.98);

  // Kadomatsu pair flanking the carpet.
  const kadomatsu = px => {
    const group2 = new THREE.Group();
    group2.position.set(px, 0, 1.55);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.42, 14), std(0x8a6b42));
    pot.position.y = 0.21;
    group2.add(pot);
    [[0, 1.15, 0], [-0.16, 0.9, 0.05], [0.16, 0.72, -0.04]].forEach(([ox, height, oz]) => {
      const bamboo = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, height, 12), std(0x7fae4c));
      bamboo.position.set(ox, 0.42 + height / 2, oz);
      bamboo.rotation.z = ox * 0.35;
      group2.add(bamboo);
      for (let i = 1; i < 3; i++) {
        const node = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.012, 6, 14), std(0x5d8a38));
        node.position.set(ox - ox * 0.35 * (height * i / 3), 0.42 + height * i / 3, oz);
        node.rotation.x = Math.PI / 2;
        group2.add(node);
      }
    });
    for (let i = 0; i < 9; i++) {
      const pine = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.5, 8), std(0x2e6b45));
      const angle = i / 9 * Math.PI * 2;
      pine.position.set(Math.cos(angle) * 0.24, 0.62 + (i % 3) * 0.14, Math.sin(angle) * 0.24);
      pine.rotation.set(Math.sin(angle) * 0.7, 0, -Math.cos(angle) * 0.7);
      group2.add(pine);
    }
    const plum = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), std(0xe85d75));
    plum.position.set(0.2, 0.95, 0.18);
    group2.add(plum);
    tree.add(group2);
  };
  kadomatsu(-1.95);
  kadomatsu(1.95);

  // Big kagami-mochi on a sanbo stand, mikan on top.
  const kagami = new THREE.Group();
  kagami.position.set(1.55, 0, 0.55);
  const sanbo = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.07, 0.62), std(0xb98a52));
  sanbo.position.y = 0.3;
  kagami.add(sanbo);
  for (const [ox, oz] of [[-0.24, -0.24], [0.24, -0.24], [-0.24, 0.24], [0.24, 0.24]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.3, 0.07), std(0xa67c46));
    leg.position.set(ox, 0.15, oz);
    kagami.add(leg);
  }
  const mochiLow = new THREE.Mesh(new THREE.SphereGeometry(0.3, 20, 14), std(0xfdfaf2, { roughness: 0.85 }));
  mochiLow.scale.y = 0.62; mochiLow.position.y = 0.47;
  const mochiHigh = new THREE.Mesh(new THREE.SphereGeometry(0.21, 18, 12), std(0xfdfaf2, { roughness: 0.85 }));
  mochiHigh.scale.y = 0.62; mochiHigh.position.y = 0.68;
  const topMikan = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 12), std(0xf07d18));
  topMikan.scale.y = 0.88; topMikan.position.y = 0.86;
  const topLeaf = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.1, 8), std(0x2e7d46));
  topLeaf.position.y = 0.97;
  kagami.add(mochiLow, mochiHigh, topMikan, topLeaf);
  tree.add(kagami);

  // Joya-no-kane bell on a wooden frame.
  const bellFrame = new THREE.Group();
  bellFrame.position.set(-1.6, 0, 0.5);
  bellFrame.rotation.y = 0.5;
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.35, 0.09), std(0x6e4a2f));
    post.position.set(side * 0.42, 0.675, 0);
    bellFrame.add(post);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.1, 0.12), std(0x5a3d26));
  beam.position.y = 1.38;
  bellFrame.add(beam);
  const bigBell = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 0.52, 18),
    std(0x8a7a4a, { metalness: 0.75, roughness: 0.35 }));
  bigBell.position.y = 1.02;
  const bellTop = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 10), bigBell.material);
  bellTop.scale.y = 0.55; bellTop.position.y = 1.28;
  const striker = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.72, 10), std(0x8a6b42));
  striker.rotation.z = Math.PI / 2;
  striker.position.set(0.55, 0.95, 0.18);
  bellFrame.add(bigBell, bellTop, striker);
  tree.add(bellFrame);

  // Presents around the base; the golden one in front is the omikuji box.
  const presentColors = [0xc1272d, 0x2e6b8a, 0x2e7d46, 0x7a4a9e, 0xe07b2a, 0x2a9d8f, 0xd94f70, 0x3a5a9e];
  const makePresent = (px, pz, size, color, ribbonColor) => {
    const present = new THREE.Group();
    present.position.set(px, 0, pz);
    present.rotation.y = px * 1.7 + pz;
    const body = new THREE.Mesh(new THREE.BoxGeometry(size, size * 0.72, size), std(color));
    body.position.y = size * 0.36;
    const lid = new THREE.Mesh(new THREE.BoxGeometry(size * 1.08, size * 0.18, size * 1.08), std(color));
    lid.position.y = size * 0.8;
    const ribbonMat = std(ribbonColor, { metalness: 0.4, roughness: 0.35 });
    const ribbonA = new THREE.Mesh(new THREE.BoxGeometry(size * 1.1, size * 0.92, size * 0.2), ribbonMat);
    ribbonA.position.y = size * 0.45;
    const ribbonB = new THREE.Mesh(new THREE.BoxGeometry(size * 0.2, size * 0.92, size * 1.1), ribbonMat);
    ribbonB.position.y = size * 0.45;
    const bow = new THREE.Mesh(new THREE.TorusGeometry(size * 0.16, size * 0.05, 8, 16), ribbonMat);
    bow.position.y = size * 0.95;
    bow.rotation.x = Math.PI / 2.4;
    present.add(body, lid, ribbonA, ribbonB, bow);
    tree.add(present);
    return { present, lid, bow };
  };
  presentColors.forEach((color, i) => {
    const angle = 0.45 + i / presentColors.length * Math.PI * 2;
    if (Math.abs(Math.sin(angle)) < 0.2 && Math.cos(angle) > 0) return;
    makePresent(Math.cos(angle) * 1.45, Math.sin(angle) * 1.45, 0.34 + (i % 3) * 0.09, color, 0xf2c14e);
  });
  const golden = makePresent(0, 1.42, 0.52, 0xd9a441, 0xc1272d);
  golden.present.rotation.y = 0;

  // Fortune slip that rises out of the golden present.
  const slipCanvas = document.createElement('canvas');
  slipCanvas.width = 256; slipCanvas.height = 384;
  const slipTexture = new THREE.CanvasTexture(slipCanvas);
  slipTexture.colorSpace = THREE.SRGBColorSpace;
  const slip = add(new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.51),
    new THREE.MeshBasicMaterial({ map: slipTexture, side: THREE.DoubleSide })), 0, 0.45, 1.42);
  slip.visible = false;

  // Easel board showing the latest fortune and the collection stamps.
  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = 640; boardCanvas.height = 800;
  const boardTexture = new THREE.CanvasTexture(boardCanvas);
  boardTexture.colorSpace = THREE.SRGBColorSpace;
  const board = add(new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.19, 0.05),
    [std(0x5a3d26), std(0x5a3d26), std(0x5a3d26), std(0x5a3d26),
      new THREE.MeshBasicMaterial({ map: boardTexture }), std(0x5a3d26)]), 1.62, 1.02, 1.72);
  board.rotation.y = -0.42;
  for (const side of [-1, 1]) {
    const leg = add(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.15, 8), std(0x5a3d26)),
      1.62 + side * 0.36, 0.5, 1.72 - side * 0.16);
    leg.rotation.z = side * 0.16;
  }

  // Collection progress survives visits (this browser only).
  const saveKey = 'metaroom.newYearTree.collection';
  let collection = { drawn: 0, daikichi: 0, tiers: [] };
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem(saveKey) || 'null');
    collection = normalizeCollection(saved);
  } catch { /* private mode: collection just does not persist */ }
  const saveCollection = () => {
    try { globalThis.localStorage?.setItem(saveKey, JSON.stringify(collection)); } catch { /* see above */ }
  };

  let latest = null;
  const drawBoard = () => {
    const ctx = boardCanvas.getContext('2d');
    ctx.fillStyle = '#fff8ea'; ctx.fillRect(0, 0, 640, 800);
    ctx.strokeStyle = '#c1272d'; ctx.lineWidth = 14; ctx.strokeRect(12, 12, 616, 776);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#7a1f2b'; ctx.font = 'bold 52px sans-serif';
    ctx.fillText(text('newYearTree.omikuji'), 320, 84, 580);
    ctx.fillStyle = '#8b735b'; ctx.font = '27px sans-serif';
    ctx.fillText(text('newYearTree.collectionStats', {
      drawn: collection.drawn, daikichi: collection.daikichi
    }), 320, 142, 580);
    if (!latest) {
      ctx.fillStyle = '#5a4632'; ctx.font = '36px sans-serif';
      ctx.fillText(text('newYearTree.howto'), 320, 210, 560);
      ctx.fillText(text('newYearTree.howto2'), 320, 268, 560);
    } else {
      const fortune = FORTUNES.find(f => f.id === latest.id);
      ctx.fillStyle = fortune.color; ctx.font = 'bold 150px sans-serif';
      ctx.fillText(text('newYearTree.fortune.' + latest.id), 320, 250, 580);
      ctx.font = '38px sans-serif'; ctx.fillStyle = '#3a2c1e';
      CATEGORIES.forEach((category, i) => {
        ctx.fillText(text('newYearTree.category.' + category) + '　' + latest.grades[i],
          320, 348 + i * 54, 560);
      });
      ctx.font = '34px sans-serif'; ctx.fillStyle = '#7a2e22';
      ctx.fillText(text('newYearTree.lucky', {
        item: text('newYearTree.luckyItem.' + latest.luckyItem),
        color: text('newYearTree.luckyColor.' + latest.luckyColor)
      }), 320, 648, 580);
      ctx.fillStyle = '#5a4632'; ctx.font = '32px sans-serif';
      ctx.fillText(text('newYearTree.message.' + latest.message), 320, 700, 580);
    }
    // Stamp row: one circle per tier, filled once collected.
    FORTUNES.forEach((fortune, i) => {
      const cx = 92 + i * 92;
      ctx.beginPath(); ctx.arc(cx, 752, 34, 0, Math.PI * 2);
      if (collection.tiers.includes(fortune.id)) { ctx.fillStyle = fortune.color; ctx.fill(); }
      ctx.strokeStyle = fortune.color; ctx.lineWidth = 4; ctx.stroke();
      ctx.fillStyle = collection.tiers.includes(fortune.id) ? '#ffffff' : fortune.color;
      ctx.font = 'bold 26px sans-serif';
      ctx.fillText(text('newYearTree.fortune.' + fortune.id), cx, 762, 64);
    });
    boardTexture.needsUpdate = true;
  };
  const drawSlip = fortune => {
    const ctx = slipCanvas.getContext('2d');
    ctx.fillStyle = '#fff8ea'; ctx.fillRect(0, 0, 256, 384);
    ctx.strokeStyle = '#c1272d'; ctx.lineWidth = 8; ctx.strokeRect(8, 8, 240, 368);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#7a1f2b'; ctx.font = 'bold 34px sans-serif';
    ctx.fillText(text('newYearTree.omikuji'), 128, 58, 220);
    const entry = FORTUNES.find(f => f.id === fortune.id);
    ctx.fillStyle = entry.color; ctx.font = 'bold 96px sans-serif';
    ctx.fillText(text('newYearTree.fortune.' + fortune.id), 128, 196, 220);
    ctx.fillStyle = '#5a4632'; ctx.font = '28px sans-serif';
    ctx.fillText(text('newYearTree.message.' + fortune.message), 128, 292, 220);
    slipTexture.needsUpdate = true;
  };
  drawBoard();

  // Snowfall and celebration bursts (confetti / fireworks share one pool).
  const SNOW_COUNT = 420;
  const snowPositions = new Float32Array(SNOW_COUNT * 3);
  for (let i = 0; i < SNOW_COUNT; i++) {
    snowPositions[i * 3] = (Math.random() - 0.5) * 7;
    snowPositions[i * 3 + 1] = Math.random() * 5.5;
    snowPositions[i * 3 + 2] = (Math.random() - 0.5) * 7;
  }
  const snowGeometry = new THREE.BufferGeometry();
  snowGeometry.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
  const snow = new THREE.Points(snowGeometry, new THREE.PointsMaterial({
    color: 0xffffff, size: 0.055, transparent: true, opacity: 0.9, depthWrite: false
  }));
  tree.add(snow);

  const BURST_COUNT = 360;
  const burstPositions = new Float32Array(BURST_COUNT * 3);
  const burstColors = new Float32Array(BURST_COUNT * 3);
  const burstVelocity = new Float32Array(BURST_COUNT * 3);
  const burstGeometry = new THREE.BufferGeometry();
  burstGeometry.setAttribute('position', new THREE.BufferAttribute(burstPositions, 3));
  burstGeometry.setAttribute('color', new THREE.BufferAttribute(burstColors, 3));
  const burst = new THREE.Points(burstGeometry, new THREE.PointsMaterial({
    size: 0.09, vertexColors: true, transparent: true, opacity: 1, depthWrite: false
  }));
  burst.visible = false;
  tree.add(burst);
  let burstLife = 0;
  const scheduledTimeouts = new Set();
  const schedule = (callback, delay) => {
    const timer = setTimeout(() => {
      scheduledTimeouts.delete(timer);
      callback();
    }, delay);
    scheduledTimeouts.add(timer);
    return timer;
  };
  const cancelSchedule = timer => {
    clearTimeout(timer);
    scheduledTimeouts.delete(timer);
  };

  const celebrate = (originY = 1.2, palette = baubleColors) => {
    for (let i = 0; i < BURST_COUNT; i++) {
      burstPositions[i * 3] = 0; burstPositions[i * 3 + 1] = originY; burstPositions[i * 3 + 2] = 1.2;
      const angle = Math.random() * Math.PI * 2, speed = 1.2 + Math.random() * 2.6;
      burstVelocity[i * 3] = Math.cos(angle) * speed * 0.7;
      burstVelocity[i * 3 + 1] = 2.2 + Math.random() * 2.8;
      burstVelocity[i * 3 + 2] = Math.sin(angle) * speed * 0.7;
      const color = new THREE.Color(palette[i % palette.length]);
      burstColors[i * 3] = color.r; burstColors[i * 3 + 1] = color.g; burstColors[i * 3 + 2] = color.b;
    }
    burstGeometry.attributes.position.needsUpdate = true;
    burstGeometry.attributes.color.needsUpdate = true;
    burst.visible = true;
    burst.material.opacity = 1;
    burstLife = 2.6;
  };

  // Light colour modes, shared with everyone in the room.
  let lightMode = 0, snowfall = true, goldenTree = collection.tiers.length === FORTUNES.length;
  shared.bind('new-year-tree', state => {
    lightMode = Number.isInteger(state.lightMode)
      ? (state.lightMode % LIGHT_MODES + LIGHT_MODES) % LIGHT_MODES : 0;
    snowfall = state.snowfall !== false;
    snow.visible = snowfall;
  });

  // Omikuji: everyone watches the same present open.
  let opening = 0;
  const fanfare = big => {
    const notes = big ? [523, 659, 784, 1047, 1319, 1568] : [659, 784, 988];
    notes.forEach((frequency, i) => schedule(() => tone(frequency, 0.4, 0.08, 'triangle'), i * 130));
  };
  const applyFortune = fortune => {
    if (!isValidFortune(fortune)) return false;
    latest = fortune;
    opening = 1;
    slip.visible = true;
    drawSlip(fortune);
    collection.drawn++;
    if (fortune.id === 'daikichi') collection.daikichi++;
    const isNew = !collection.tiers.includes(fortune.id);
    if (isNew) collection.tiers.push(fortune.id);
    saveCollection();
    drawBoard();
    fanfare(fortune.id === 'daikichi');
    if (fortune.id === 'daikichi') celebrate(1.1);
    if (collection.tiers.length >= FORTUNES.length && !goldenTree) {
      goldenTree = true;
      schedule(() => celebrate(4.6, [0xffd95e, 0xe8b93c, 0xfff2c8]), 700);
    }
    return true;
  };
  const ringBell = count => {
    tone(196, 1.6, 0.12, 'sine');
    tone(294, 1.1, 0.05, 'sine');
    bigBell.rotation.z = 0.16;
    if (count === BELL_GOAL) celebrate(3.4, [0xffd95e, 0xe23b4e, 0xffffff]);
  };
  const chimeWish = () => {
    tone(880, 0.3, 0.06, 'triangle');
    schedule(() => tone(1175, 0.35, 0.06, 'triangle'), 140);
  };

  const visits = new TreeVisits();
  let seen = { drawn: 0, bell: 0, wished: 0 };
  entities.place('ai-test-room.new-year-tree-visits', visits, {
    prompts: false,
    onChange() {
      const now = visits.state, before = seen;
      seen = { drawn: now.drawn, bell: now.bell, wished: now.wished };
      const fresh = at => visits.world.time - at < 2;
      if (now.drawn !== before.drawn && isValidFortune(now.fortune)) {
        if (fresh(now.drawnAt) && group.visible) applyFortune(now.fortune);
        else {
          latest = now.fortune;
          drawBoard();
        }
      }
      if (now.bell !== before.bell && fresh(now.rungAt) && group.visible) ringBell(now.bell);
      const added = Math.min(now.wished - before.wished, now.wishes.length);
      if (added > 0) {
        for (const index of now.wishes.slice(-added)) addEma(index);
        if (added === 1 && group.visible) chimeWish();
      }
    }
  });

  // Jingle Bells on the audio plugin's tone voice.
  let musicTimers = [];
  const playMusic = () => {
    if (musicTimers.length) {
      musicTimers.forEach(cancelSchedule);
      musicTimers = [];
      return;
    }
    const melody = [
      [659, 1], [659, 1], [659, 2], [659, 1], [659, 1], [659, 2],
      [659, 1], [784, 1], [523, 1.5], [587, 0.5], [659, 4],
      [698, 1], [698, 1], [698, 1.5], [698, 0.5], [698, 1], [659, 1],
      [659, 0.5], [659, 0.5], [659, 1], [587, 1], [587, 1], [659, 1], [587, 2], [784, 2]
    ];
    let at = 0;
    for (const [frequency, beats] of melody) {
      const timer = schedule(() => tone(frequency, 0.32, 0.07, 'triangle'), at);
      musicTimers.push(timer);
      at += beats * 300;
    }
    musicTimers.push(schedule(() => { musicTimers = []; }, at));
  };

  hooks.on('room:leave', ({ id }) => {
    if (id !== 'ai-test-room') return;
    for (const timer of scheduledTimeouts) clearTimeout(timer);
    scheduledTimeouts.clear();
    musicTimers = [];
    burstLife = 0;
    burst.visible = false;
  });
  hooks.on('room:enter', ({ id }) => {
    if (id === 'ai-test-room') drawBanner();
  });

  const front = { x: bx, z: bz + 2.6 };
  exhibit('ai-test-new-year-tree-present', () => ({
    target: front, reach: 1.7,
    name: text('newYearTree.title'),
    verb: text('newYearTree.openPresent'),
    run: () => entities.perform(visits, 'draw')
  }));
  exhibit('ai-test-new-year-tree-lights', () => ({
    target: { x: bx - 1.9, z: bz + 2.2 }, reach: 1.5,
    name: text('newYearTree.lightMode', { mode: text('newYearTree.lightMode.' + lightMode) }),
    verb: text('newYearTree.cycleLights'),
    run: () => shared.cycle('new-year-tree', 'lightMode')
  }));
  exhibit('ai-test-new-year-tree-snow', () => ({
    target: { x: bx + 1.9, z: bz + 2.2 }, reach: 1.5,
    name: text('newYearTree.snowfall'),
    verb: text(snowfall ? 'newYearTree.snowOff' : 'newYearTree.snowOn'),
    run: () => shared.toggle('new-year-tree', 'snowfall')
  }));
  exhibit('ai-test-new-year-tree-bell', () => ({
    target: { x: bx - 1.6, z: bz + 1.3 }, reach: 1.5,
    name: text('newYearTree.bell', { count: visits.state.bell, goal: BELL_GOAL }),
    verb: text('newYearTree.ringBell'),
    run: () => entities.perform(visits, 'ring')
  }));
  exhibit('ai-test-new-year-tree-wish', () => ({
    target: { x: bx + 1.55, z: bz + 1.35 }, reach: 1.5,
    name: text('newYearTree.wishName', { count: wishCount }),
    verb: text('newYearTree.makeWish'),
    run: () => entities.perform(visits, 'wish', Math.floor(Math.random() * 6))
  }));
  exhibit('ai-test-new-year-tree-music', () => ({
    target: { x: bx, z: bz + 2.6 }, reach: 1.7,
    name: text('newYearTree.music'),
    verb: text(musicTimers.length ? 'newYearTree.musicStop' : 'newYearTree.musicPlay'),
    run: playMusic
  }));

  let time = 0;
  let lightUpdateTime = 0;
  const animatedLightColor = new THREE.Color();
  const lightPalette = [0xffd95e, 0xff9e5e, 0xfff2c8, 0xff7a6b];
  hooks.on('frame', dt => {
    if (!group.visible || !isNearby({ x: bx, z: bz }, 16)) return;
    const frameDelta = Math.min(dt, 0.05);
    time += frameDelta;
    star.rotation.y = time * 0.9;
    star.material.emissiveIntensity = 1.4 + Math.sin(time * 2.6) * 0.5;
    warmLight.intensity = 13 + Math.sin(time * 2.2) * 2.5;
    lightUpdateTime += frameDelta;
    if (lightUpdateTime >= 1 / 30) {
      lightUpdateTime %= 1 / 30;
      for (let i = 0; i < LIGHT_COUNT; i++) {
        if (goldenTree) animatedLightColor.setHSL(0.12, 0.9, 0.55 + 0.2 * Math.sin(time * 3 + i));
        else if (lightMode === 1) animatedLightColor.setHSL((i / LIGHT_COUNT + time * 0.08) % 1, 0.85, 0.6);
        else if (lightMode === 2) animatedLightColor.setHex(i % 2 ? 0xffffff : 0xe23b4e);
        else if (lightMode === 3) {
          const flicker = 0.45 + 0.3 * Math.sin(time * 7 + lightSpots[i].phase * 5);
          animatedLightColor.setRGB(flicker, flicker * 0.72, flicker * 0.38);
        } else {
          animatedLightColor.setHex(lightPalette[i % lightPalette.length])
            .multiplyScalar(0.75 + 0.45 * Math.sin(time * 2.4 + lightSpots[i].phase));
        }
        lights.setColorAt(i, animatedLightColor);
      }
      if (lights.instanceColor) lights.instanceColor.needsUpdate = true;
    }
    if (snowfall) {
      for (let i = 0; i < SNOW_COUNT; i++) {
        snowPositions[i * 3 + 1] -= frameDelta * (0.35 + (i % 5) * 0.07);
        snowPositions[i * 3] += Math.sin(time * 1.3 + i) * frameDelta * 0.12;
        if (snowPositions[i * 3 + 1] < 0) snowPositions[i * 3 + 1] = 5.5;
      }
      snowGeometry.attributes.position.needsUpdate = true;
    }
    if (opening > 0) {
      opening = Math.max(0, opening - frameDelta / OPENING_SECONDS);
      const lift = Math.sin(Math.min(1, (1 - opening) * 2.2) * Math.PI / 2);
      golden.lid.position.y = 0.42 + lift * 0.55;
      golden.lid.rotation.z = lift * 0.7;
      golden.bow.position.y = 0.49 + lift * 0.55;
      slip.position.y = 0.45 + lift * 0.85;
      slip.rotation.y = Math.sin(time * 2) * 0.18;
      if (opening === 0) { slip.visible = false; golden.lid.position.y = 0.42; golden.lid.rotation.z = 0; }
    }
    if (bigBell.rotation.z !== 0) bigBell.rotation.z *= Math.max(0, 1 - frameDelta * 2.4);
    if (burstLife > 0) {
      burstLife -= frameDelta;
      for (let i = 0; i < BURST_COUNT; i++) {
        burstVelocity[i * 3 + 1] -= frameDelta * 3.4;
        burstPositions[i * 3] += burstVelocity[i * 3] * frameDelta;
        burstPositions[i * 3 + 1] += burstVelocity[i * 3 + 1] * frameDelta;
        burstPositions[i * 3 + 2] += burstVelocity[i * 3 + 2] * frameDelta;
      }
      burstGeometry.attributes.position.needsUpdate = true;
      burst.material.opacity = Math.max(0, Math.min(1, burstLife));
      if (burstLife <= 0) burst.visible = false;
    }
    emaGroup.children.forEach((plaque, i) => {
      plaque.rotation.z = Math.sin(time * 1.6 + i * 1.3) * 0.05;
    });
  }, { active: () => group.visible });
}
