import { staticCanvasTexture } from 'metaroom/canvas-texture.js';
import * as THREE from 'three';

// Mob arena: the crowd-runner from the ads, actually playable. A cannon on the
// deck fires a blue crowd down a lane; walking left/right on the deck aims it.
// Multiplier gates really multiply the crowd, a red crowd pushes back and
// trades one-for-one on contact, and whatever survives chews through the gold
// boss's HP. Clearing a stage pays coins and raises boss HP, enemy rate and
// gate multipliers. If the red crowd overruns the base, retry the stage.
//
// Multiplayer is host-authoritative (flock-lantern style): the host simulates
// and broadcasts packed crowd positions plus game state about eight times a
// second. Guests render that crowd; a guest standing on the deck sends their
// aim to the host, and anyone can press start (the host decides).
//
// Lane coordinates for the simulation: u across the lane (-5..5), v along it
// (0 at the cannon, LANE_LENGTH at the boss). World placement lives in the
// installer; the pure functions below only know u/v so they can be tested.
export const MOB_LANE_LENGTH = 21;
export const MOB_BLUE_CAP = 600;
export const MOB_RED_CAP = 400;
const BLUE_SPEED = 3.4;
const RED_SPEED = 1.7;
const GATE_ROWS = [4.5, 8.5, 12.5, 16.5];

export function mobStageConfig(stage) {
  const s = Math.max(1, Math.floor(Number.isFinite(stage) ? stage : 1));
  const mul = value => ({ op: 'mul', value });
  const div = value => ({ op: 'div', value });
  return {
    stage: s,
    bossHp: Math.round(800 * 1.5 ** (s - 1) / 10) * 10,
    baseHp: 25,
    blueRate: Math.min(8, 4 + (s - 1) * 0.35),
    enemyRate: Math.min(24, 6 + (s - 1) * 1.8),
    reward: 40 + 30 * s,
    // Left/right gate of each row, nearest the cannon first. The last row is
    // the ad's big multiplier, growing toward x100 on later stages.
    gates: [
      [mul(3), mul(2)],
      [mul(Math.min(6, 2 + s)), div(2)],
      [div(2), mul(Math.min(8, 3 + s))],
      [mul(Math.min(100, 8 * 2 ** (s - 1))), mul(3)],
    ],
  };
}

// Crowd count after a gate. Never negative, never past the pool cap.
export function applyGate(count, gate) {
  const n = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
  if (!gate || !Number.isFinite(gate.value) || gate.value <= 0) return n;
  const next = gate.op === 'mul' ? n * gate.value
    : gate.op === 'div' ? Math.floor(n / gate.value)
    : gate.op === 'add' ? n + gate.value
    : gate.op === 'sub' ? n - gate.value
    : n;
  return Math.min(MOB_BLUE_CAP, Math.max(0, Math.floor(next)));
}

export function createMobState(stage = 1, coins = 0, clears = 0) {
  const config = mobStageConfig(stage);
  return {
    stage: config.stage, phase: 'ready', time: 0,
    bossHp: config.bossHp, baseHp: config.baseHp,
    coins, clears, blue: [], red: [],
    emitAcc: 0, enemyAcc: 0, rng: (config.stage * 2654435761) >>> 0,
  };
}

function nextRand(state) {
  state.rng = (state.rng * 1664525 + 1013904223) >>> 0;
  return state.rng / 4294967296;
}

function spawn(state, list, u, v, cap) {
  if (list.length >= cap) return;
  list.push({ u, v, w: (nextRand(state) - 0.5) * 0.35, g: 0 });
}

// One fixed simulation step. Deterministic for a given state and cannon aim:
// the same seed and inputs always produce the same crowd and outcome.
export function simulateMobStep(state, dt, cannonU = 0) {
  if (state.phase !== 'playing') return state;
  const config = mobStageConfig(state.stage);
  const step = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.05);
  state.time += step;
  const aim = Math.min(4.2, Math.max(-4.2, Number.isFinite(cannonU) ? cannonU : 0));

  state.emitAcc += config.blueRate * step;
  while (state.emitAcc >= 1) {
    state.emitAcc -= 1;
    spawn(state, state.blue, aim + (nextRand(state) - 0.5) * 0.5, 0.2, MOB_BLUE_CAP);
  }
  state.enemyAcc += config.enemyRate * step;
  while (state.enemyAcc >= 1) {
    state.enemyAcc -= 1;
    spawn(state, state.red, (nextRand(state) - 0.5) * 7.2, MOB_LANE_LENGTH - 0.6, MOB_RED_CAP);
  }

  // Blue crowd runs south, multiplying at gates it crosses.
  const blueNext = [];
  for (const unit of state.blue) {
    const prevV = unit.v;
    unit.v += BLUE_SPEED * step;
    unit.u = Math.min(4.8, Math.max(-4.8, unit.u + unit.w * step));
    let alive = true;
    for (let row = 0; row < GATE_ROWS.length; row++) {
      if (!(unit.g & (1 << row)) && prevV < GATE_ROWS[row] && unit.v >= GATE_ROWS[row]) {
        unit.g |= 1 << row;
        const gate = config.gates[row][unit.u < 0 ? 0 : 1];
        // A division gate thins the crowd: each unit survives with
        // probability 1/value, matching applyGate on the whole crowd.
        const copies = gate.op === 'div'
          ? (nextRand(state) < 1 / gate.value ? 1 : 0)
          : applyGate(1, gate);
        if (copies === 0) alive = false;
        else {
          for (let i = 1; i < copies && blueNext.length + state.blue.length < MOB_BLUE_CAP + 64; i++)
            blueNext.push({ u: Math.min(4.8, Math.max(-4.8, unit.u + (nextRand(state) - 0.5) * 2.6)), v: unit.v - nextRand(state) * 0.3, w: (nextRand(state) - 0.5) * 0.35, g: unit.g });
        }
      }
    }
    if (!alive) continue;
    if (unit.v >= MOB_LANE_LENGTH - 0.7) {
      state.bossHp = Math.max(0, state.bossHp - 1);
      continue;
    }
    blueNext.push(unit);
  }
  state.blue = blueNext.slice(0, MOB_BLUE_CAP);

  // Red crowd pushes north toward the cannon line.
  const redNext = [];
  for (const unit of state.red) {
    unit.v -= RED_SPEED * step;
    unit.u = Math.min(4.8, Math.max(-4.8, unit.u + unit.w * step));
    if (unit.v <= 0.25) {
      state.baseHp = Math.max(0, state.baseHp - 1);
      continue;
    }
    redNext.push(unit);
  }
  state.red = redNext;

  // Contact trades one for one. Bucket reds by lane position so the check
  // stays near-linear even with a full x100 crowd.
  const buckets = new Map();
  for (const unit of state.red) {
    const key = Math.floor(unit.v * 2);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(unit);
  }
  const deadRed = new Set();
  state.blue = state.blue.filter(unit => {
    const key = Math.floor(unit.v * 2);
    for (const k of [key - 1, key, key + 1]) {
      for (const foe of buckets.get(k) ?? []) {
        if (!deadRed.has(foe) && Math.abs(foe.u - unit.u) < 0.42 && Math.abs(foe.v - unit.v) < 0.42) {
          deadRed.add(foe);
          return false;
        }
      }
    }
    return true;
  });
  if (deadRed.size) state.red = state.red.filter(unit => !deadRed.has(unit));

  if (state.bossHp <= 0) {
    state.phase = 'cleared';
    state.clears++;
    state.coins += config.reward;
  } else if (state.baseHp <= 0) {
    state.phase = 'lost';
  }
  return state;
}

export function startMobStage(state, stage = state.stage) {
  const fresh = createMobState(stage, state.coins, state.clears);
  fresh.phase = 'playing';
  return fresh;
}

// ---- World placement -------------------------------------------------------
// Arena south of the west campus: entrance gap in the campus south border at
// local x -21..-15, deck just inside, lane running south to the boss.
const CX = -18;               // lane centre, local x
const CANNON_Z = -71.6;       // v = 0
const DECK = { minX: -22.6, maxX: -13.4, minZ: -71.3, maxZ: -69.1 };
const STATE_EVERY = 0.125;

export function installMobControl({ host, x, z, group, box, material, wood, exhibit, hooks, colliders, localPlayer, text, nameplate }) {
  const mp = () => host.plugins.get('multiplayer');
  const connected = () => mp()?.isConnected?.() === true;
  const isHost = () => !connected() || mp().isHost();

  let state = createMobState(1);
  let cannonU = 0;
  let guestAim = null;        // host side: latest aim sent by a guest on the deck
  let guestAimAt = -Infinity;
  let clock = 0;
  // What this screen renders. On the host it mirrors the simulation; on a
  // guest it lerps toward the host's packed positions.
  let viewBlue = [], viewRed = [];

  const laneZ = v => z + CANNON_Z - v;
  const laneX = u => x + CX + u;

  // Arena floor, rails and end wall. The lane itself stays walkable so a
  // visitor can stand in the crowd; the rails keep the arena readable.
  const sand = material(0xd8b98a);
  box(CX, 0.02, CANNON_Z - MOB_LANE_LENGTH / 2 - 1, 11.4, 0.04, MOB_LANE_LENGTH + 5.5, sand);
  const rail = material(0x8a5a3b);
  for (const side of [-1, 1]) {
    box(CX + side * 5.45, 0.28, CANNON_Z - MOB_LANE_LENGTH / 2, 0.28, 0.56, MOB_LANE_LENGTH + 2.4, rail);
    colliders.push({
      minX: x + CX + side * 5.45 - 0.14, maxX: x + CX + side * 5.45 + 0.14,
      minZ: z + CANNON_Z - MOB_LANE_LENGTH - 1.2, maxZ: z + CANNON_Z + 1.2, topY: 0.56,
    });
    // Fence posts along the rail, like the ad's track edge.
    for (let i = 0; i <= 10; i++)
      box(CX + side * 5.45, 0.45, CANNON_Z + 1 - i * (MOB_LANE_LENGTH + 2) / 10, 0.16, 0.9, 0.16, wood);
  }
  box(CX, 0.8, CANNON_Z - MOB_LANE_LENGTH - 2.6, 11.4, 1.6, 0.4, material(0x6b4a2f));
  colliders.push({
    minX: x + CX - 5.7, maxX: x + CX + 5.7,
    minZ: z + CANNON_Z - MOB_LANE_LENGTH - 2.8, maxZ: z + CANNON_Z - MOB_LANE_LENGTH - 2.4, topY: 1.6,
  });
  // Deck: a painted platform the player walks on to aim. Nearly flat so it
  // never blocks the entrance path.
  box(CX, 0.045, (DECK.minZ + DECK.maxZ) / 2, DECK.maxX - DECK.minX, 0.09, DECK.maxZ - DECK.minZ, material(0x3d6e8f));
  for (let i = -4; i <= 4; i++)
    box(CX + i, 0.095, (DECK.minZ + DECK.maxZ) / 2, 0.07, 0.012, DECK.maxZ - DECK.minZ - 0.2, material(0xbfe3f2));

  // Entrance arch over the campus border gap, sign facing the campus.
  for (const side of [-1, 1]) {
    box(CX + side * 3.1, 1.6, -69, 0.4, 3.2, 0.4, wood);
    colliders.push({
      minX: x + CX + side * 3.1 - 0.2, maxX: x + CX + side * 3.1 + 0.2,
      minZ: z - 69.2, maxZ: z - 68.8, topY: 3.2,
    });
  }
  box(CX, 3.35, -69, 6.8, 0.35, 0.45, wood);
  const signCanvas = document.createElement('canvas');
  signCanvas.width = 1024; signCanvas.height = 160;
  const sctx = signCanvas.getContext('2d', { willReadFrequently: true });
  sctx.fillStyle = '#173a5e'; sctx.fillRect(0, 0, 1024, 160);
  sctx.strokeStyle = '#ffd54f'; sctx.lineWidth = 10; sctx.strokeRect(8, 8, 1008, 144);
  sctx.fillStyle = '#ffffff'; sctx.font = 'bold 84px sans-serif';
  sctx.textAlign = 'center'; sctx.textBaseline = 'middle';
  sctx.fillText(text('mob.title'), 512, 84, 960);
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(5.6, 0.875),
    new THREE.MeshBasicMaterial({ map: staticCanvasTexture(signCanvas), side: THREE.DoubleSide })
  );
  sign.position.set(x + CX, 2.75, z - 68.75);
  group.add(sign);

  // Cannon: blue base and barrel that slides with the aim.
  const cannon = new THREE.Group();
  const cannonBase = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 0.5, 16), material(0x2470c8));
  cannonBase.position.y = 0.25;
  cannon.add(cannonBase);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 1.1, 14), material(0x54a8e8));
  barrel.position.set(0, 0.72, -0.35);
  barrel.rotation.x = Math.PI / 2.6;
  cannon.add(barrel);
  const muzzle = new THREE.Mesh(
    new THREE.TorusGeometry(0.24, 0.06, 8, 18),
    new THREE.MeshStandardMaterial({ color: 0xffd54f, emissive: 0xffb300, emissiveIntensity: 0.5 })
  );
  muzzle.position.set(0, 0.95, -0.78);
  cannon.add(muzzle);
  cannon.position.set(laneX(0), 0.05, z + CANNON_Z + 0.4);
  group.add(cannon);
  colliders.push({
    minX: x + CX - 4.6, maxX: x + CX + 4.6,
    minZ: z + CANNON_Z - 0.1, maxZ: z + CANNON_Z + 0.9, topY: 0.55,
  });

  // Gold boss at the far end with a floating HP plate.
  const boss = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: 0xf2b83b, metalness: 0.65, roughness: 0.3, emissive: 0x6b4400, emissiveIntensity: 0.35 });
  const bossBody = new THREE.Mesh(new THREE.SphereGeometry(1.25, 24, 18), gold);
  bossBody.position.y = 1.45;
  bossBody.scale.y = 1.15;
  boss.add(bossBody);
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), gold);
    arm.position.set(side * 1.45, 1.5, 0.25);
    boss.add(arm);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), material(0x20242a));
    eye.position.set(side * 0.42, 1.95, 1.12);
    boss.add(eye);
  }
  for (let i = -2; i <= 2; i++) {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.55, 8), gold);
    spike.position.set(i * 0.42, 3.05 - Math.abs(i) * 0.12, 0);
    boss.add(spike);
  }
  boss.position.set(x + CX, 0, laneZ(MOB_LANE_LENGTH + 0.9));
  group.add(boss);
  colliders.push({
    minX: x + CX - 1.7, maxX: x + CX + 1.7,
    minZ: laneZ(MOB_LANE_LENGTH + 0.9) - 1.2, maxZ: laneZ(MOB_LANE_LENGTH + 0.9) + 1.2, topY: 2.9,
  });
  const hpCanvas = document.createElement('canvas');
  hpCanvas.width = 512; hpCanvas.height = 128;
  const hctx = hpCanvas.getContext('2d', { willReadFrequently: true });
  const hpTexture = new THREE.CanvasTexture(hpCanvas);
  hpTexture.colorSpace = THREE.SRGBColorSpace;
  const hpPlate = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 0.65),
    new THREE.MeshBasicMaterial({ map: hpTexture, transparent: true, side: THREE.DoubleSide })
  );
  hpPlate.position.set(x + CX, 3.85, laneZ(MOB_LANE_LENGTH + 0.9));
  group.add(hpPlate);
  const drawHp = () => {
    hctx.clearRect(0, 0, 512, 128);
    hctx.fillStyle = 'rgba(24,20,16,0.85)';
    hctx.fillRect(56, 14, 400, 100);
    hctx.strokeStyle = '#ffd54f'; hctx.lineWidth = 6; hctx.strokeRect(56, 14, 400, 100);
    hctx.fillStyle = '#ffd54f'; hctx.font = 'bold 64px sans-serif';
    hctx.textAlign = 'center'; hctx.textBaseline = 'middle';
    hctx.fillText(String(state.bossHp), 256, 66);
    hpTexture.needsUpdate = true;
  };

  // Multiplier gates: translucent panels with big labels, rebuilt per stage.
  const gateGroup = new THREE.Group();
  group.add(gateGroup);
  const gateLabel = gate => gate.op === 'mul' ? '×' + gate.value : '÷' + gate.value;
  const drawGates = () => {
    while (gateGroup.children.length) {
      const child = gateGroup.children.pop();
      child.geometry?.dispose?.();
      child.material?.map?.dispose?.();
      child.material?.dispose?.();
    }
    const config = mobStageConfig(state.stage);
    GATE_ROWS.forEach((v, row) => {
      config.gates[row].forEach((gate, side) => {
        const good = gate.op === 'mul' && gate.value >= 4;
        const bad = gate.op === 'div';
        const color = bad ? 0xe84a4a : good ? 0x9b4de8 : 0x37b24d;
        const u = side === 0 ? -2.5 : 2.5;
        const panel = new THREE.Mesh(
          new THREE.PlaneGeometry(4.9, 1.45),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false })
        );
        panel.position.set(laneX(u), 0.82, laneZ(v));
        gateGroup.add(panel);
        const canvas = document.createElement('canvas');
        canvas.width = 384; canvas.height = 160;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.fillStyle = '#ffffff'; ctx.font = 'bold 104px sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 10;
        ctx.fillText(gateLabel(gate), 192, 84);
        const label = new THREE.Mesh(
          new THREE.PlaneGeometry(2.3, 0.96),
          new THREE.MeshBasicMaterial({ map: staticCanvasTexture(canvas), transparent: true, side: THREE.DoubleSide })
        );
        label.position.set(laneX(u), 1.0, laneZ(v) + 0.03);
        gateGroup.add(label);
        for (const edge of [-2.45, 0, 2.45])
          box(CX + u + edge, 0.85, CANNON_Z - v, 0.09, 1.7, 0.09, material(0x39424e));
      });
    });
  };

  // Stage board and start pedestal flanking the entrance, facing the campus.
  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = 640; boardCanvas.height = 400;
  const bctx = boardCanvas.getContext('2d', { willReadFrequently: true });
  const boardTexture = new THREE.CanvasTexture(boardCanvas);
  boardTexture.colorSpace = THREE.SRGBColorSpace;
  const drawBoard = () => {
    const config = mobStageConfig(state.stage);
    bctx.fillStyle = 'rgba(18,26,40,0.94)';
    bctx.fillRect(0, 0, 640, 400);
    bctx.strokeStyle = state.phase === 'cleared' ? '#ffd600' : state.phase === 'lost' ? '#e84a4a' : '#54a8e8';
    bctx.lineWidth = 8; bctx.strokeRect(10, 10, 620, 380);
    bctx.textAlign = 'center';
    bctx.fillStyle = '#ffffff'; bctx.font = 'bold 46px sans-serif';
    bctx.fillText(text('mob.title'), 320, 66);
    bctx.font = 'bold 40px sans-serif';
    bctx.fillText(text('mob.status', { stage: state.stage, boss: state.bossHp, base: state.baseHp }), 320, 132);
    bctx.font = '32px sans-serif'; bctx.fillStyle = '#bfe3f2';
    bctx.fillText(text('mob.counts', { blue: viewBlue.length, red: viewRed.length, coins: state.coins, clears: state.clears }), 320, 190);
    bctx.font = 'bold 36px sans-serif';
    bctx.fillStyle = state.phase === 'playing' ? '#a5d6a7' : '#ffd54f';
    const hint = state.phase === 'playing' ? text('mob.hintAim')
      : state.phase === 'cleared' ? text('mob.cleared', { reward: config.reward })
      : state.phase === 'lost' ? text('mob.lost')
      : text('mob.hintStart');
    bctx.fillText(hint, 320, 262, 600);
    bctx.font = '28px sans-serif'; bctx.fillStyle = '#cfd8dc';
    bctx.fillText(text('mob.howto'), 320, 322, 600);
    bctx.fillText(text('mob.nextReward', { reward: config.reward }), 320, 364, 600);
    boardTexture.needsUpdate = true;
    drawHp();
  };
  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9, 1.19),
    new THREE.MeshBasicMaterial({ map: boardTexture, side: THREE.DoubleSide })
  );
  board.position.set(x + CX - 5.6, 1.25, z - 68.3);
  board.rotation.y = 0.35;
  group.add(board);
  for (const side of [-1, 1]) box(CX - 5.6 + side * 0.75, 0.35, -68.42, 0.08, 0.7, 0.08, wood);
  colliders.push({ minX: x + CX - 6.6, maxX: x + CX - 4.6, minZ: z - 68.55, maxZ: z - 68.1, topY: 1.85 });
  nameplate?.(CX - 5.6, 0.42, -68.05, 0.35);

  const pedestalX = CX + 5.6, pedestalZ = -68.3;
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.22, 0.85, 12), wood);
  post.position.set(x + pedestalX, 0.425, z + pedestalZ);
  group.add(post);
  const startButton = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 20, 14),
    new THREE.MeshStandardMaterial({ color: 0x37b24d, emissive: 0x37b24d, emissiveIntensity: 0.6, roughness: 0.35 })
  );
  startButton.position.set(x + pedestalX, 0.98, z + pedestalZ);
  group.add(startButton);
  colliders.push({
    minX: x + pedestalX - 0.22, maxX: x + pedestalX + 0.22,
    minZ: z + pedestalZ - 0.22, maxZ: z + pedestalZ + 0.22, topY: 0.95,
  });

  // Crowds: one instanced capsule mesh per side.
  const crowdGeo = new THREE.CapsuleGeometry(0.14, 0.3, 3, 8);
  const blueMesh = new THREE.InstancedMesh(crowdGeo, new THREE.MeshStandardMaterial({ color: 0x2f7fe0, roughness: 0.55 }), MOB_BLUE_CAP);
  const redMesh = new THREE.InstancedMesh(crowdGeo, new THREE.MeshStandardMaterial({ color: 0xe03a2f, roughness: 0.55 }), MOB_RED_CAP);
  blueMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  redMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(blueMesh, redMesh);
  const dummy = new THREE.Object3D();
  const renderCrowd = (mesh, list, phase) => {
    const count = Math.min(list.length, mesh.instanceMatrix.count);
    for (let i = 0; i < count; i++) {
      const unit = list[i];
      const bounce = Math.abs(Math.sin(clock * 9 + i * 1.7 + phase)) * (state.phase === 'cleared' ? 0.22 : 0.09);
      dummy.position.set(laneX(unit.u), 0.32 + bounce, laneZ(unit.v));
      dummy.rotation.set(0.18, phase === 0 ? Math.PI : 0, Math.sin(clock * 9 + i * 1.7 + phase) * 0.12);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
  };

  const localAim = () => {
    const p = localPlayer?.group?.position;
    if (!p) return null;
    const lx = p.x - x, lz = p.z - z;
    if (lx < DECK.minX || lx > DECK.maxX || lz < DECK.minZ || lz > DECK.maxZ) return null;
    return Math.min(4.2, Math.max(-4.2, lx - CX));
  };

  const pack = list => list.map(unit => Math.round((unit.u + 5) * 20) * 512 + Math.round(unit.v * 20));
  const unpack = packed => (Array.isArray(packed) ? packed : []).map(code => ({
    u: Math.floor(code / 512) / 20 - 5,
    v: (code % 512) / 20,
  }));

  const broadcast = () => {
    if (!connected() || !isHost()) return;
    hooks.emit('multiplayer:send', 'mob:state', {
      stage: state.stage, phase: state.phase, bossHp: state.bossHp, baseHp: state.baseHp,
      coins: state.coins, clears: state.clears, cannonU,
      blue: pack(state.blue), red: pack(state.red),
    });
  };

  const beginStage = stage => {
    state = startMobStage(state, stage);
    drawGates();
    drawBoard();
    broadcast();
  };
  const requestStart = () => {
    // Pressing during play restarts the stage, so the button always works.
    const next = state.phase === 'cleared' ? state.stage + 1 : state.stage;
    if (isHost()) beginStage(next);
    else if (connected()) hooks.emit('multiplayer:send', 'mob:start', {});
  };

  exhibit('ai-test-mob-start', () => ({
    target: { x: x + pedestalX, z: z + pedestalZ },
    reach: 1.0,
    name: text('mob.title'),
    verb: state.phase === 'cleared' ? text('mob.nextStage')
      : state.phase === 'ready' ? text('mob.start') : text('mob.retry'),
    run: requestStart,
  }));

  hooks.on('multiplayer:event', (name, data, { id }) => {
    if (!connected()) return;
    if (isHost()) {
      if (!mp().members().includes(id)) return;
      if (name === 'mob:start') requestStart();
      else if (name === 'mob:aim' && Number.isFinite(data?.u)) {
        guestAim = Math.min(4.2, Math.max(-4.2, data.u));
        guestAimAt = clock;
      }
    } else if (id === mp().hostId() && name === 'mob:state' && data) {
      const stageChanged = data.stage !== state.stage;
      state = {
        ...state,
        stage: data.stage, phase: data.phase, bossHp: data.bossHp, baseHp: data.baseHp,
        coins: data.coins, clears: data.clears,
      };
      cannonU = Number.isFinite(data.cannonU) ? data.cannonU : cannonU;
      viewBlue = unpack(data.blue);
      viewRed = unpack(data.red);
      if (stageChanged) drawGates();
      drawBoard();
    }
  });

  let accumulator = 0, stateClock = 0, aimClock = 0, boardClock = 0;
  hooks.on('frame', dt => {
    if (!group.visible) return;
    const step = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.05);
    clock += step;

    if (isHost()) {
      const aim = localAim();
      if (aim !== null) cannonU = aim;
      else if (guestAim !== null && clock - guestAimAt < 1.5) cannonU = guestAim;
      if (state.phase === 'playing') {
        accumulator += step;
        let guard = 0;
        while (accumulator >= 1 / 30 && guard++ < 4) {
          simulateMobStep(state, 1 / 30, cannonU);
          accumulator -= 1 / 30;
          if (state.phase !== 'playing') { drawBoard(); broadcast(); break; }
        }
      }
      viewBlue = state.blue;
      viewRed = state.red;
      if (connected()) {
        stateClock += step;
        if (stateClock >= STATE_EVERY) { stateClock = 0; broadcast(); }
      }
      boardClock += step;
      if (state.phase === 'playing' && boardClock >= 0.5) { boardClock = 0; drawBoard(); }
    } else {
      // Guest: send deck aim to the host a few times a second.
      const aim = localAim();
      aimClock += step;
      if (aim !== null && aimClock >= 0.15) {
        aimClock = 0;
        hooks.emit('multiplayer:send', 'mob:aim', { u: aim });
      }
    }

    cannon.position.x = laneX(cannonU);
    muzzle.material.emissiveIntensity = state.phase === 'playing' ? 0.9 + Math.sin(clock * 14) * 0.35 : 0.35;
    startButton.material.emissiveIntensity = state.phase === 'playing' ? 0.15 : 0.75 + Math.sin(clock * 5) * 0.3;
    boss.position.y = state.phase === 'cleared' ? Math.abs(Math.sin(clock * 6)) * 0.25 : Math.sin(clock * 2) * 0.05;
    boss.rotation.y = Math.sin(clock * 0.8) * 0.14;
    renderCrowd(blueMesh, viewBlue, 0);
    renderCrowd(redMesh, viewRed, 2.1);
  }, { active: () => group.visible });

  drawGates();
  drawBoard();
}
