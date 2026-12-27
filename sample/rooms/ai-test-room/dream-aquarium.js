import * as THREE from 'three';
import { EntityObject } from 'metaroom/world/entity/entity-object.js';
import { roomPoint } from './layout.js';

// Growth game on top of the tank: scatter food and the school gathers to eat
// for a few seconds. A meal pays most when the tank's colour theme matches
// what the fish currently crave (shown on the board, changes after every
// meal), and a stronger current adds a bonus — except that a whirlpool
// sweeps unmatched food away for almost nothing. Growth raises the level
// (the fish and turtle visibly grow); filling level 5 clears the tank once
// in a golden celebration and starts a new round, keeping the clear count.
// Theme and current stay in the simple shared exhibits; the growth itself
// is this entity, so every visitor feeds the same fish.
export const AQUARIUM_GOALS = [40, 90, 150, 220, 300]; // cumulative growth to Lv2-5, then clear
export const AQUARIUM_EAT_SECONDS = 8;

export function aquariumLevel(growth) {
  let level = 1;
  for (const goal of AQUARIUM_GOALS.slice(0, -1)) if (growth >= goal) level++;
  return level;
}

export function aquariumMealPoints({ theme, craving, current }) {
  const matched = theme === craving;
  if (current === 2 && !matched) return 4; // the whirlpool sweeps the food away
  return 8 + (matched ? 12 : 0) + [0, 4, 8][current];
}

// One meal against a growth state at time `now`. Returns false while the
// fish are still eating the previous meal.
export function applyAquariumMeal(state, { theme, current }, now) {
  if (now < state.fedUntil) return false;
  const points = aquariumMealPoints({ theme, craving: state.craving, current });
  state.lastGain = points;
  state.meals++;
  state.fedUntil = now + AQUARIUM_EAT_SECONDS;
  // The next craving is always a different theme, so the colour button
  // stays part of every round of feeding.
  state.craving = (state.craving + 1 + (state.meals % 3)) % 4;
  state.growth += points;
  if (state.growth >= AQUARIUM_GOALS.at(-1)) {
    state.clears++;
    state.growth = 0;
    state.celebrateUntil = now + 6;
  }
  return true;
}

export class AquariumGrowth extends EntityObject {
  static state = { growth: 0, meals: 0, clears: 0, craving: 0, lastGain: 0, fedUntil: 0, celebrateUntil: 0 };
  static actions = {
    feed: {
      accepts: value => Number.isInteger(value?.theme) && value.theme >= 0 && value.theme < 4 &&
        Number.isInteger(value?.current) && value.current >= 0 && value.current < 3,
      reach: 4
    }
  };
  feed(_player, meal) {
    if (!applyAquariumMeal(this.state, meal, this.world.time))
      return this.refuse('sample.aiTest.aquariumFeed.eating');
  }
}

export function installDreamAquarium({ x, z, group, box, material, canvasTexture, exhibit, hooks, text, wood, trim, colliders, nameplate, shared, entities, isNearby = () => true }) {
  // B: a dream aquarium in the north-east corner, beside the nursery.
  // A school of procedural fish circles the tank with jellyfish, bubbles
  // and swaying seaweed; visitors can recolor the whole tank, raise the
  // current, or scatter food and watch the school gather at the surface.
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
  box(tank.x, 0.84, tank.z, 2.25, 0.1, 1.3, new THREE.MeshStandardMaterial({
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
  let theme = 0, current = 0, tankTime = 0;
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
    const entry = { swimmer, tail, phase: i * Math.PI * 2 / 12,
      radiusX: 0.55 + (i % 4) * 0.14, radiusZ: 0.26 + (i % 3) * 0.11,
      baseY: 1.18 + (i % 5) * 0.14, speed: 0.5 + (i % 4) * 0.09 };
    // They only swim while someone is near, so they start inside the tank.
    swimmer.position.set(x + tank.x + Math.cos(entry.phase) * entry.radiusX, entry.baseY,
      z + tank.z + Math.sin(entry.phase) * entry.radiusZ);
    fish.push(entry);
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
  turtle.position.set(x + tank.x + 0.72, 1.34, z + tank.z);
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

  // Growth state: shared through the entity when available, local otherwise.
  const growth = new AquariumGrowth();
  const localGrowth = { growth: 0, meals: 0, clears: 0, craving: 0, lastGain: 0, fedUntil: 0, celebrateUntil: 0 };
  let placed = false;
  const growthState = () => placed ? growth.state : localGrowth;
  const worldNow = () => placed ? growth.world.time : performance.now() / 1000;
  const eating = () => worldNow() < growthState().fedUntil;
  const celebrating = () => worldNow() < growthState().celebrateUntil;
  let shownEating = false, shownCelebrating = false;

  const updateTheme = () => {
    const fishColors = celebrating() ? [0xffd95e, 0xf5bd68, 0xfff2c8] : themes[theme].fish;
    fishColors.forEach((color, i) => fishMaterials[i].color.setHex(color));
    waterMaterial.color.setHex(themes[theme].water);
    backdropMaterial.color.setHex(themes[theme].tint);
    coralMaterial.color.setHex(themes[theme].coral);
    jellyMaterial.color.setHex(themes[theme].fish[2]);
    themeButton.color.setHex(themes[theme].fish[0]);
  };

  // Growth board on the front of the stand, right of the nameplate: level,
  // progress to the next level, what the fish crave now, and the last meal.
  // Redrawn only when the state (or eating/celebrating) changes.
  const plateCanvas = document.createElement('canvas');
  plateCanvas.width = 640;
  plateCanvas.height = 240;
  const pctx = plateCanvas.getContext('2d', { willReadFrequently: true });
  const plateTexture = new THREE.CanvasTexture(plateCanvas);
  plateTexture.colorSpace = THREE.SRGBColorSpace;
  const drawBoard = () => {
    const state = growthState();
    const level = aquariumLevel(state.growth);
    const goal = AQUARIUM_GOALS[level - 1];
    const prev = level > 1 ? AQUARIUM_GOALS[level - 2] : 0;
    pctx.fillStyle = 'rgba(10, 42, 64, 0.94)';
    pctx.fillRect(0, 0, 640, 240);
    pctx.strokeStyle = celebrating() ? '#ffd95e' : '#7dd3e8';
    pctx.lineWidth = 6;
    pctx.strokeRect(8, 8, 624, 224);
    pctx.textAlign = 'center';
    pctx.fillStyle = '#ffffff';
    pctx.font = 'bold 38px sans-serif';
    pctx.fillText(text('aquariumBoard.title'), 320, 50);
    pctx.font = 'bold 34px sans-serif';
    pctx.fillText(text('aquariumBoard.status', { level, growth: state.growth, goal }), 320, 98);
    pctx.fillStyle = '#1d4e63';
    pctx.fillRect(120, 112, 400, 18);
    pctx.fillStyle = '#f5bd68';
    pctx.fillRect(120, 112, 400 * Math.min(1, (state.growth - prev) / (goal - prev)), 18);
    pctx.font = '27px sans-serif';
    pctx.fillStyle = '#bfe9f5';
    pctx.fillText(text('aquariumBoard.meals', { meals: state.meals, clears: state.clears }), 320, 162);
    pctx.font = 'bold 29px sans-serif';
    pctx.fillStyle = celebrating() ? '#ffd95e' : eating() ? '#a5d6a7' : '#ffe0b2';
    const hint = celebrating() ? text('aquariumBoard.cleared')
      : eating() ? text('aquariumBoard.gain', { points: state.lastGain })
      : text('aquariumBoard.craving', {
          craving: text('aquarium.theme.' + (state.craving + 1)),
          theme: text('aquarium.theme.' + (theme + 1))
        });
    pctx.fillText(hint, 320, 206, 600);
    plateTexture.needsUpdate = true;
  };
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.525),
    new THREE.MeshBasicMaterial({ map: plateTexture }));
  plate.position.set(x + tank.x + 0.55, 0.38, z + tank.z + 0.86);
  group.add(plate);

  const applyGrowth = () => {
    const scale = 0.78 + aquariumLevel(growthState().growth) * 0.11;
    for (const entry of fish) entry.swimmer.scale.setScalar(scale);
    turtle.scale.setScalar(scale);
    food.visible = eating();
    shownEating = eating();
    shownCelebrating = celebrating();
    updateTheme();
    drawBoard();
  };
  if (entities) {
    entities.place('ai-test-room.aquarium-growth', growth, {
      position: { x: x + tank.x, y: 0, z: z + tank.z }, prompts: false, onChange: applyGrowth
    });
    placed = true;
  }
  updateTheme();
  applyGrowth();
  shared?.bind('aquarium', state => {
    theme = state.theme; current = state.current;
    updateTheme();
    drawBoard(); // the craving line names the current theme too
  });
  const feed = () => {
    if (placed) entities.perform(growth, 'feed', { theme, current });
    else if (applyAquariumMeal(localGrowth, { theme, current }, worldNow())) applyGrowth();
  };
  const controls = [
    ['ai-test-aquarium', -0.8, themeButton,
      () => text('aquarium', { theme: text('aquarium.theme.' + (theme + 1)) }),
      () => text('aquarium.verb'),
      () => shared ? shared.cycle('aquarium', 'theme') : (theme = (theme + 1) % themes.length, updateTheme())],
    ['ai-test-aquarium-current', 0, new THREE.MeshBasicMaterial({ color: 0x75d9e8 }),
      () => text('aquariumCurrent', { current: text('aquariumCurrent.' + (current + 1)) }),
      () => text('aquariumCurrent.verb'),
      () => shared ? shared.cycle('aquarium', 'current') : (current = (current + 1) % currents.length)],
    ['ai-test-aquarium-feed', 0.8, new THREE.MeshBasicMaterial({ color: 0xf5bd68 }),
      () => text(eating() ? 'aquariumFeed.eating' : 'aquariumFeed.idle'),
      () => text('aquariumFeed.scatter'),
      feed]
  ];
  for (const [id, offset, buttonMaterial, name, verb, run] of controls) {
    box(tank.x + offset, 0.79, tank.z + 0.68, 0.26, 0.14, 0.26, buttonMaterial);
    exhibit(id, () => ({
      target: { x: x + tank.x + offset, z: z + tank.z + 1.35 },
      reach: 0.6, name: name(), verb: verb(), run
    }));
  }
  const desired = new THREE.Vector3(), ahead = new THREE.Vector3();
  const aquariumPosition = { x: x + tank.x, z: z + tank.z };
  const aquariumActive = () => group.visible && isNearby(aquariumPosition);
  hooks.on('frame', dt => {
    if (!aquariumActive()) return;
    // Clamp resumed/background-tab frames to avoid fish and particles jumping.
    const step = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.05);
    tankTime += step;
    const feeding = eating();
    // Eating and celebrating end by the clock, not by a state change, so
    // refresh the board, food and golden colours when either flips.
    if (feeding !== shownEating || celebrating() !== shownCelebrating) applyGrowth();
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
      entry.swimmer.position.lerp(desired, Math.min(1, step * 2.2));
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
      bubblePositions[i * 3 + 1] += step * (0.14 + currents[current] * 0.08) * (feeding ? 2.2 : 1);
      if (bubblePositions[i * 3 + 1] > 1.08) bubblePositions[i * 3 + 1] = 0;
    }
    bubbleGeometry.attributes.position.needsUpdate = true;
    if (feeding) {
      for (let i = 0; i < foodCount; i++) {
        foodPositions[i * 3 + 1] -= step * 0.16;
        if (foodPositions[i * 3 + 1] < 0) foodPositions[i * 3 + 1] = 0.45;
      }
      foodGeometry.attributes.position.needsUpdate = true;
    }
  }, { active: aquariumActive });
  nameplate(tank.x - 0.85, 0.4, tank.z + 0.87); // left of the growth board
}
