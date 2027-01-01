import * as THREE from 'three';
import { EntityObject } from 'metaroom/world/entity/entity-object.js';
import { roomPoint } from './layout.js';

// Diary quest: the board south-east of the diary table asks for
// clue words from the explorer's three pages (snow and river on
// day 1, compass and stars on day 2, cabin and lamp on day 3).
// Turn to the page that mentions the asked word and slip the
// bookmark in; later rounds ask for two, then three words in a
// row, and a wrong bookmark loses the words found so far. The
// page itself is this entity, shared by everyone, so the whole
// room reads the same page (it used to be a plain shared cycle
// with nothing to find). The prompt text also disagreed with
// the illustrated pages; the language files now match them.
export const DIARY_CELEBRATE_SECONDS = 8;

// Asked pages per round, by design: one clue at first, then
// two, then three, never the same page twice in a row, and the
// first clue of a round is never the page the previous round
// cleared on, so a round cannot clear without turning a page.
// Every eight rounds the pattern shifts by one page.
const DIARY_ROUNDS = [[1], [2], [0, 1], [2, 0],
  [1, 2, 0], [2, 1, 0], [1, 0, 2], [0, 2, 1]];

// Clues of a round as { page, word } pairs; word picks one of
// the page's two clue words, alternating so repeats vary.
export function diaryClues(round) {
  const shift = Math.floor(round / DIARY_ROUNDS.length);
  return DIARY_ROUNDS[round % DIARY_ROUNDS.length].map((page, i) => ({
    page: (page + shift) % 3,
    word: (round + i) % 2
  }));
}

// One shared diary operation: 'turn' advances the page,
// 'bookmark' claims the current page mentions the asked word.
// Returns true only on a clear.
export function applyDiaryAction(state, action, now) {
  if (action === 'turn') {
    state.page = (state.page + 1) % 3;
    return false;
  }
  if (action !== 'bookmark') return false;
  const clues = diaryClues(state.round);
  if (state.page !== clues[state.step].page) {
    state.misses++;
    state.lastMissAt = now;
    state.step = 0;
    state.found = [];
    return false;
  }
  // Shared diffs need a replaced array, not an in-place push.
  state.found = [...state.found, state.page];
  state.step++;
  if (state.step < clues.length) return false;
  state.clears++;
  state.round++;
  state.step = 0;
  state.found = [];
  state.celebrateUntil = now + DIARY_CELEBRATE_SECONDS;
  return true;
}

export class DiaryQuest extends EntityObject {
  static state = { page: 0, step: 0, found: [], round: 0,
    clears: 0, misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  static actions = {
    turn: { reach: Infinity },
    bookmark: { reach: Infinity }
  };
  turn() { applyDiaryAction(this.state, 'turn', this.world.time); }
  bookmark() { applyDiaryAction(this.state, 'bookmark', this.world.time); }
}

// Nursery quest: the board west of the flowerpot asks for a bloom
// colour. Choose that seed colour from the row on the stand,
// plant it, and keep watering whenever the growth pauses thirsty
// (later rounds pause more often); harvesting a bloom of the
// asked colour clears the round with a gold flower. The whole
// plant is this entity, shared by everyone: growth is derived
// from the shared watering anchor instead of local frame
// accumulation, so every screen sees the same sprout at the same
// size (it used to grow separately on each visitor's screen, and
// a second visitor found an empty pot).
export const NURSERY_BLOOM_COLORS = [0xf2b65c, 0xd88ebc, 0x9ac7ed, 0xf1e2a4];
export const NURSERY_GROW_SECONDS = 12;
export const NURSERY_CELEBRATE_SECONDS = 8;

// Deterministic target for a round. The colour steps by one each
// round, so it always changes and the seed that just cleared
// cannot clear the next round unchanged; the first target
// differs from the seed row's starting choice.
export function nurseryTarget(round) {
  return (round + 1) % NURSERY_BLOOM_COLORS.length;
}

// Waterings a round needs before the bloom: one at first, then
// the growth pauses thirsty more often as rounds advance.
export function nurseryWaters(round) {
  return Math.min(3, 1 + Math.floor(round / 2));
}

// Growth 0..1 at a moment. After each watering the plant grows
// toward that watering's share of the whole and then waits
// thirsty, so nobody can water once and walk away in later
// rounds; the last watering lets it bloom.
export function nurseryGrowth(state, now) {
  if (state.stage === 'empty') return 0;
  if (state.stage === 'seedling') return state.growthBase;
  const cap = state.waters / nurseryWaters(state.round);
  return Math.min(cap,
    state.growthBase + Math.max(0, now - state.anchorAt) / NURSERY_GROW_SECONDS);
}

export function nurseryPhase(state, now) {
  if (state.stage !== 'growing') return state.stage;
  const growth = nurseryGrowth(state, now);
  if (growth >= 1) return 'blooming';
  return growth >= state.waters / nurseryWaters(state.round)
    ? 'thirsty' : 'growing';
}

// One shared nursery operation: 'seed' cycles the chosen seed
// colour (only while the pot is empty, so a planted flower's
// colour is settled), 'tend' plants, waters or harvests
// depending on the phase. Returns true only on a clear.
export function applyNurseryAction(state, action, now) {
  if (action === 'seed') {
    if (state.stage === 'empty')
      state.seed = (state.seed + 1) % NURSERY_BLOOM_COLORS.length;
    return false;
  }
  if (action !== 'tend') return false;
  const phase = nurseryPhase(state, now);
  if (phase === 'empty') {
    state.stage = 'seedling';
    state.planted = state.seed;
    state.waters = 0;
    state.growthBase = 0.05;
    state.anchorAt = now;
  } else if (phase === 'seedling' || phase === 'thirsty') {
    state.stage = 'growing';
    state.waters++;
    state.growthBase = nurseryGrowth(state, now);
    state.anchorAt = now;
  } else if (phase === 'blooming') {
    // The archive keeps the last four harvested colours whole:
    // shared diffs need a replaced array, not an in-place push.
    state.archive = [...state.archive, state.planted].slice(-4);
    state.harvests++;
    state.stage = 'empty';
    state.waters = 0;
    state.growthBase = 0;
    if (state.planted !== nurseryTarget(state.round)) {
      state.misses++;
      state.lastMissAt = now;
      return false;
    }
    state.clears++;
    state.round++;
    state.celebrateUntil = now + NURSERY_CELEBRATE_SECONDS;
    return true;
  }
  return false;
}

export class NurseryQuest extends EntityObject {
  static state = { stage: 'empty', seed: 0, planted: 0, waters: 0,
    growthBase: 0, anchorAt: 0, archive: [], harvests: 0,
    round: 0, clears: 0, misses: 0, lastMissAt: -999,
    celebrateUntil: 0 };
  static actions = {
    seed: { reach: Infinity },
    tend: { reach: Infinity }
  };
  seed() { applyNurseryAction(this.state, 'seed', this.world.time); }
  tend() { applyNurseryAction(this.state, 'tend', this.world.time); }
}

export function installCommonExhibits({ x, z, group, box, material, canvasTexture, exhibit, hooks, text, wall, wood, frame, colliders, partitions, credit, shared, entities }) {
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
  const diaryQuest = new DiaryQuest();
  const diaryLocal = { page: 0, step: 0, found: [], round: 0,
    clears: 0, misses: 0, lastMissAt: -999, celebrateUntil: 0 };
  let diaryPlaced = false;
  const diaryState = () => diaryPlaced ? diaryQuest.state : diaryLocal;
  const diaryNow = () => diaryPlaced ? diaryQuest.world.time
    : performance.now() / 1000;
  const diaryCelebrating = () => diaryNow() < diaryState().celebrateUntil;
  const diaryMissed = () => diaryNow() - diaryState().lastMissAt < 1.2;
  // The bookmark ribbon lying on the book: red while searching,
  // gold while the clear is celebrated.
  const ribbonMaterial = new THREE.MeshStandardMaterial({
    color: 0xb03a48, emissive: 0x5c1420, emissiveIntensity: 0.5 });
  const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.006, 0.34),
    ribbonMaterial);
  ribbon.position.set(x + diaryX + 0.16, 0.862, z + diaryZ + 0.04);
  ribbon.rotation.y = 0.25;
  group.add(ribbon);
  // Quest board south-east of the table, facing the visitors who
  // approach the diary from that side; it lists the asked words.
  const diaryBoardGroup = new THREE.Group();
  diaryBoardGroup.position.set(x + diaryX + 1.35, 0, z + diaryZ + 1.25);
  diaryBoardGroup.rotation.y = Math.PI / 4;
  group.add(diaryBoardGroup);
  const diaryPost = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.045, 0.95, 10), frame);
  diaryPost.position.set(0, 0.48, -0.05);
  diaryBoardGroup.add(diaryPost);
  const diaryBacking = new THREE.Mesh(
    new THREE.BoxGeometry(0.92, 1.22, 0.06), frame);
  diaryBacking.position.y = 1.3;
  diaryBoardGroup.add(diaryBacking);
  const diaryCanvas = document.createElement('canvas');
  diaryCanvas.width = 384;
  diaryCanvas.height = 512;
  const dctx = diaryCanvas.getContext('2d', { willReadFrequently: true });
  const diaryBoardTexture = new THREE.CanvasTexture(diaryCanvas);
  diaryBoardTexture.colorSpace = THREE.SRGBColorSpace;
  const diaryBoard = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 1.15),
    new THREE.MeshBasicMaterial({ map: diaryBoardTexture }));
  diaryBoard.position.set(0, 1.3, 0.035);
  diaryBoardGroup.add(diaryBoard);
  colliders.push({ minX: x + diaryX + 1.05, maxX: x + diaryX + 1.65,
    minZ: z + diaryZ + 0.95, maxZ: z + diaryZ + 1.55, topY: 1.91 });
  let diaryShownCelebrating = false;
  let diaryShownMissed = false;
  const drawDiaryBoard = () => {
    const current = diaryState();
    const clues = diaryClues(current.round);
    dctx.fillStyle = 'rgba(43, 36, 28, 0.96)';
    dctx.fillRect(0, 0, 384, 512);
    dctx.strokeStyle = diaryCelebrating() ? '#ffd95e' : '#d8b98a';
    dctx.lineWidth = 6;
    dctx.strokeRect(8, 8, 368, 496);
    dctx.textAlign = 'center';
    dctx.fillStyle = '#ffffff';
    dctx.font = 'bold 30px sans-serif';
    dctx.fillText(text('diaryBoard.title'), 192, 56, 350);
    dctx.font = '28px sans-serif';
    clues.forEach((clue, i) => {
      const done = i < current.step;
      const asked = i === current.step;
      dctx.fillStyle = done ? '#ffd95e' : asked ? '#ffffff' : '#a99f8d';
      dctx.fillText(text('diaryBoard.clue', {
        word: text('diary.clue.' + (clue.page * 2 + clue.word + 1)),
        mark: done ? ' ✓' : asked ? ' ←' : ''
      }), 192, 130 + i * 54, 350);
    });
    dctx.fillStyle = '#d8cdb8';
    dctx.fillText(text('diaryBoard.page', { page: current.page + 1 }),
      192, 130 + clues.length * 54 + 14, 350);
    dctx.font = '26px sans-serif';
    dctx.fillText(text('diaryBoard.progress',
      { round: current.round + 1, clears: current.clears }), 192, 372, 350);
    dctx.font = 'bold 23px sans-serif';
    dctx.fillStyle = diaryCelebrating() ? '#ffd95e'
      : diaryMissed() ? '#ff9a8a' : '#ffe0b2';
    dctx.fillText(diaryCelebrating() ? text('diaryBoard.cleared')
      : diaryMissed() ? text('diaryBoard.missed')
        : text('diaryBoard.hint'), 192, 446, 350);
    diaryBoardTexture.needsUpdate = true;
  };
  const syncDiary = () => {
    diaryShownCelebrating = diaryCelebrating();
    diaryShownMissed = diaryMissed();
    diaryPage = diaryState().page;
    diaryFace.map = diaryIllustrations[diaryPage];
    ribbonMaterial.color.setHex(diaryShownCelebrating ? 0xffd95e : 0xb03a48);
    ribbonMaterial.emissive.setHex(
      diaryShownCelebrating ? 0x8a6a14 : 0x5c1420);
    drawDiaryBoard();
  };
  const performDiary = action => {
    if (diaryPlaced) { entities.perform(diaryQuest, action); return; }
    applyDiaryAction(diaryLocal, action, diaryNow());
    syncDiary();
  };
  if (entities) {
    entities.place('ai-test-room.diary-quest', diaryQuest, {
      prompts: false, onChange: () => syncDiary()
    });
    diaryPlaced = true;
  }
  exhibit('ai-test-explorer-diary', () => ({
    target: { x: x + diaryX + 0.95, z: z + diaryZ }, reach: 0.85,
    name: text('diary.' + (diaryPage + 1)), verb: text('diary.turn'),
    run: () => performDiary('turn')
  }));
  exhibit('ai-test-diary-bookmark', () => ({
    target: { x: x + diaryX + 0.55, z: z + diaryZ + 0.95 }, reach: 0.7,
    name: text('diaryBookmark'), verb: text('diaryBookmark.verb'),
    run: () => performDiary('bookmark')
  }));
  hooks.on('frame', () => {
    if (diaryCelebrating() !== diaryShownCelebrating ||
      diaryMissed() !== diaryShownMissed) syncDiary();
  }, { active: () => group.visible &&
    (diaryCelebrating() !== diaryShownCelebrating ||
      diaryMissed() !== diaryShownMissed) });
  syncDiary();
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
  let growth = 0;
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
  // Seed row on the stand's north edge: the four bloom colours
  // to choose from before planting, the chosen one raised.
  const seedChoices = NURSERY_BLOOM_COLORS.map((color, i) => {
    const seed = new THREE.Mesh(seedGeometry,
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.15 }));
    seed.position.set(x + nurseryX + (i - 1.5) * 0.19, 0.76, z + nurseryZ - 0.43);
    seed.scale.set(1, 0.65, 1.35);
    group.add(seed);
    return seed;
  });
  box(nurseryX, 0.725, nurseryZ - 0.43, 0.82, 0.05, 0.19, frame);
  const quest = new NurseryQuest();
  const local = { stage: 'empty', seed: 0, planted: 0, waters: 0,
    growthBase: 0, anchorAt: 0, archive: [], harvests: 0,
    round: 0, clears: 0, misses: 0, lastMissAt: -999,
    celebrateUntil: 0 };
  let placed = false;
  const state = () => placed ? quest.state : local;
  const now = () => placed ? quest.world.time : performance.now() / 1000;
  const celebrating = () => now() < state().celebrateUntil;
  const missed = () => now() - state().lastMissAt < 1.2;
  const perform = action => {
    if (placed) { entities.perform(quest, action); return; }
    applyNurseryAction(local, action, now());
    sync();
  };
  // Quest board west of the stand, facing the visitors who tend
  // the pot from that side; the swatch is the asked bloom colour.
  const boardGroup = new THREE.Group();
  boardGroup.position.set(x + nurseryX - 1.55, 0, z + nurseryZ + 0.95);
  boardGroup.rotation.y = -Math.PI / 2 + 0.35;
  group.add(boardGroup);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.95, 10), frame);
  post.position.set(0, 0.48, -0.05);
  boardGroup.add(post);
  const backing = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.22, 0.06), frame);
  backing.position.y = 1.3;
  boardGroup.add(backing);
  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = 384;
  boardCanvas.height = 512;
  const bctx = boardCanvas.getContext('2d', { willReadFrequently: true });
  const boardTexture = new THREE.CanvasTexture(boardCanvas);
  boardTexture.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 1.15),
    new THREE.MeshBasicMaterial({ map: boardTexture }));
  board.position.set(0, 1.3, 0.035);
  boardGroup.add(board);
  colliders.push({ minX: x + nurseryX - 1.85, maxX: x + nurseryX - 1.25,
    minZ: z + nurseryZ + 0.65, maxZ: z + nurseryZ + 1.25, topY: 1.91 });
  const swatch = color => '#' + color.toString(16).padStart(6, '0');
  const drawBoard = () => {
    const current = state();
    const target = nurseryTarget(current.round);
    const chosen = current.stage === 'empty' ? current.seed : current.planted;
    const phase = nurseryPhase(current, now());
    bctx.fillStyle = 'rgba(32, 49, 59, 0.96)';
    bctx.fillRect(0, 0, 384, 512);
    bctx.strokeStyle = celebrating() ? '#ffd95e' : '#9ac7ed';
    bctx.lineWidth = 6;
    bctx.strokeRect(8, 8, 368, 496);
    bctx.textAlign = 'center';
    bctx.fillStyle = '#ffffff';
    bctx.font = 'bold 30px sans-serif';
    bctx.fillText(text('nurseryBoard.title'), 192, 56, 350);
    bctx.font = '28px sans-serif';
    const rows = [
      [target, text('nurseryBoard.target',
        { color: text('nursery.color.' + (target + 1)) }), chosen === target],
      [chosen, text('nurseryBoard.chosen',
        { color: text('nursery.color.' + (chosen + 1)),
          mark: chosen === target ? ' ✓' : '' }), chosen === target]
    ];
    rows.forEach(([color, label, ok], i) => {
      const y = 124 + i * 56;
      bctx.fillStyle = swatch(NURSERY_BLOOM_COLORS[color]);
      bctx.beginPath();
      bctx.arc(56, y - 9, 15, 0, Math.PI * 2);
      bctx.fill();
      bctx.fillStyle = ok ? '#ffd95e' : '#cdd8f5';
      bctx.fillText(label, 204, y, 300);
    });
    bctx.fillStyle = '#cdd8f5';
    bctx.fillText(text('nurseryBoard.waters',
      { done: current.waters, total: nurseryWaters(current.round) }), 192, 248, 350);
    // Growth gauge: the white marker pauses at each watering's
    // share until somebody waters again.
    const gaugeX = 52, gaugeW = 280, gaugeY = 282;
    bctx.fillStyle = '#1d3442';
    bctx.fillRect(gaugeX, gaugeY, gaugeW, 26);
    bctx.fillStyle = phase === 'blooming' ? '#ffd95e' : '#7ec850';
    bctx.fillRect(gaugeX, gaugeY, gaugeW * nurseryGrowth(current, now()), 26);
    bctx.font = '26px sans-serif';
    bctx.fillStyle = '#cdd8f5';
    bctx.fillText(text('nurseryBoard.progress',
      { round: current.round + 1, clears: current.clears }), 192, 372, 350);
    bctx.font = 'bold 23px sans-serif';
    bctx.fillStyle = celebrating() ? '#ffd95e'
      : missed() ? '#ff9a8a' : '#ffe0b2';
    bctx.fillText(celebrating() ? text('nurseryBoard.cleared')
      : missed() ? text('nurseryBoard.missed')
        : text('nurseryBoard.hint.' + phase), 192, 446, 350);
    boardTexture.needsUpdate = true;
  };
  let shownCelebrating = false;
  let shownMissed = false;
  const sync = () => {
    const current = state();
    shownCelebrating = celebrating();
    shownMissed = missed();
    const shown = current.stage === 'empty' ? current.seed : current.planted;
    petal.color.setHex(shownCelebrating ? 0xffd95e : NURSERY_BLOOM_COLORS[shown]);
    seedChoices.forEach((seed, i) => {
      const chosen = current.stage === 'empty' && i === current.seed;
      seed.position.y = chosen ? 0.84 : 0.76;
      seed.material.emissiveIntensity = chosen ? 0.65 : 0.15;
    });
    seedArchive.forEach((seed, i) => {
      const color = current.archive[i];
      seed.visible = color !== undefined;
      if (seed.visible) seed.material.color.setHex(NURSERY_BLOOM_COLORS[color]);
    });
    growth = nurseryGrowth(current, now());
    updatePlant();
    drawBoard();
  };
  if (entities) {
    entities.place('ai-test-room.nursery-quest', quest, {
      prompts: false, onChange: () => sync()
    });
    placed = true;
  }
  const nurseryTargetPoint = { x: x + nurseryX - 1.1, z: z + nurseryZ };
  exhibit('ai-test-nursery', () => {
    const phase = nurseryPhase(state(), now());
    return {
      target: nurseryTargetPoint, reach: 0.8,
      name: text('nursery', { state: text('nursery.' + phase) }),
      verb: text('nursery.' + phase + '.verb'),
      run: () => perform('tend')
    };
  });
  exhibit('ai-test-nursery-seed', () => {
    if (state().stage !== 'empty') return null;
    return {
      target: { x: x + nurseryX - 0.55, z: z + nurseryZ - 0.75 }, reach: 0.7,
      name: text('nursery.seed',
        { color: text('nursery.color.' + (state().seed + 1)) }),
      verb: text('nursery.seed.verb'),
      run: () => perform('seed')
    };
  });
  hooks.on('frame', () => {
    // Growth derives from the shared anchor, so skipping frames
    // while the plant waits thirsty or nobody looks loses nothing.
    if (celebrating() !== shownCelebrating || missed() !== shownMissed) {
      sync();
      return;
    }
    growth = nurseryGrowth(state(), now());
    updatePlant();
    drawBoard();
  }, { active: () => group.visible &&
    (nurseryPhase(state(), now()) === 'growing' ||
      celebrating() !== shownCelebrating || missed() !== shownMissed) });
  sync();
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
