import { staticCanvasTexture } from 'metaroom/canvas-texture.js';
import * as THREE from 'three';

// Mob arena: the crowd-runner from the ads, actually playable. A cannon on the
// deck fires a blue crowd down one of three lanes; walking left/centre/right
// on the deck chooses the lane (and its gate column) for the next units.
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
// Three lanes, left / centre / right. Units stay in the lane they spawn in,
// so a lane is a real choice: each column of gates has its own product, and
// the richest column also draws the heaviest enemy traffic.
export const MOB_LANES = [-3.4, 0, 3.4];
export function mobLaneForAim(u) {
  return u < -1.7 ? 0 : u > 1.7 ? 2 : 1;
}
export function mobLaneBounds(lane) {
  const centre = MOB_LANES[lane] ?? 0;
  return [centre - 1.35, centre + 1.35];
}
export const MOB_RED_CAP = 400;
const BLUE_SPEED = 3.4;
const RED_SPEED = 1.7;
const GATE_ROWS = [4.5, 8.5, 12.5, 16.5];

// Stage kinds cycle so consecutive stages play differently: a plain push, a
// fast swarm, slow armoured brutes, then a boss that slams often.
export const MOB_STAGE_KINDS = ['normal', 'swarm', 'brutes', 'slammer'];
// Coin upgrades bought between (or during) stages; levels persist across
// stages and retries. power: boss damage per blue unit, rate: cannon output,
// base: base HP.
export const MOB_UPGRADES = {
  power: { baseCost: 60 },
  rate: { baseCost: 50 },
  base: { baseCost: 40 },
};
export function mobUpgradeCost(key, level) {
  const def = MOB_UPGRADES[key];
  if (!def) return Infinity;
  return def.baseCost * (Math.max(0, Math.floor(level) || 0) + 1);
}
export function normalizeMobUpgrades(upgrades) {
  const out = {};
  for (const key of Object.keys(MOB_UPGRADES))
    out[key] = Math.min(20, Math.max(0, Math.floor(upgrades?.[key]) || 0));
  return out;
}
// Spend coins on one upgrade level. Returns false (and changes nothing) when
// the key is unknown or the coins are short, so the board can say why.
export function buyMobUpgrade(state, key) {
  if (!MOB_UPGRADES[key]) return false;
  state.upgrades = normalizeMobUpgrades(state.upgrades);
  if (state.upgrades[key] >= 20) return false;
  const cost = mobUpgradeCost(key, state.upgrades[key]);
  if (state.coins < cost) return false;
  state.coins -= cost;
  state.upgrades[key]++;
  if (key === 'base') state.baseHp += 10;
  state.events?.push({ type: 'buy', key });
  return true;
}

export function mobStageConfig(stage) {
  const s = Math.max(1, Math.floor(Number.isFinite(stage) ? stage : 1));
  const mul = value => ({ op: 'mul', value });
  const div = value => ({ op: 'div', value });
  const kind = MOB_STAGE_KINDS[(s - 1) % MOB_STAGE_KINDS.length];
  // Three gate columns (one per lane), each a different bet:
  //  - rich: the big final multiplier, but its lane draws most enemies
  //  - steady: a division early, then solid growth
  //  - trap: looks generous up front (x4) and quietly halves later
  // Columns rotate lanes every stage so the answer is read, not memorised.
  const columns = [
    { gates: [mul(3), mul(Math.min(6, 2 + s)), div(2), mul(Math.min(100, 8 * 2 ** (s - 1)))], weight: 0.45 },
    { gates: [mul(2), div(2), mul(Math.min(8, 3 + s)), mul(3 + Math.floor((s - 1) / 2))], weight: 0.3 },
    { gates: [mul(4), mul(2), div(2), mul(2)], weight: 0.25 },
  ];
  const shift = (s - 1) % 3;
  const lanes = [0, 1, 2].map(i => columns[(i + shift) % 3]);
  const gates = GATE_ROWS.map((_, row) => lanes.map(lane => lane.gates[row]));
  const laneWeights = lanes.map(lane => lane.weight);
  return {
    stage: s,
    kind,
    bossHp: Math.round(800 * 1.32 ** (s - 1) * (kind === 'slammer' ? 1.2 : 1) / 10) * 10,
    baseHp: 25,
    blueRate: Math.min(8, 4 + (s - 1) * 0.35),
    enemyRate: Math.min(22, (6 + (s - 1) * 1.2) * (kind === 'swarm' ? 1.5 : kind === 'brutes' ? 0.65 : 1)),
    reward: 40 + 30 * s,
    // Enemy mix: runners from stage 2, armoured brutes from stage 3.
    runnerShare: s >= 2 ? (kind === 'swarm' ? 0.45 : 0.25) : 0,
    bruteShare: s >= 3 ? (kind === 'brutes' ? 0.4 : 0.15) : 0,
    // Boss boulder slam cadence (seconds between slams).
    slamEvery: kind === 'slammer' ? 5.5 : 9,
    gates, laneWeights,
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

export function createMobState(stage = 1, coins = 0, clears = 0, upgrades = null) {
  const config = mobStageConfig(stage);
  const levels = normalizeMobUpgrades(upgrades);
  return {
    stage: config.stage, phase: 'ready', time: 0,
    bossHp: config.bossHp, baseHp: config.baseHp + levels.base * 10,
    coins, clears, upgrades: levels, blue: [], red: [],
    combo: 0, comboAt: -Infinity, events: [],
    attack: { nextAt: config.slamEvery, warnAt: null, u: 0, v: 12 },
    emitAcc: 0, enemyAcc: 0, rng: (config.stage * 2654435761) >>> 0,
  };
}

function nextRand(state) {
  state.rng = (state.rng * 1664525 + 1013904223) >>> 0;
  return state.rng / 4294967296;
}

function spawn(state, list, u, v, cap) {
  if (list.length >= cap) return;
  const lane = mobLaneForAim(u);
  const [lo, hi] = mobLaneBounds(lane);
  list.push({
    u: Math.min(hi, Math.max(lo, MOB_LANES[lane] + (nextRand(state) - 0.5) * 1.8)),
    v, w: (nextRand(state) - 0.5) * 0.35, g: 0, t: 0, hp: 1, l: lane,
  });
}
function pickLane(state, weights) {
  let roll = nextRand(state);
  for (let lane = 0; lane < 3; lane++) {
    roll -= weights[lane] ?? 1 / 3;
    if (roll <= 0) return lane;
  }
  return 2;
}
// Red types: 0 normal, 1 runner (fast, fragile), 2 brute (slow, armoured,
// hits the base harder).
function spawnRed(state, config) {
  if (state.red.length >= MOB_RED_CAP) return;
  const roll = nextRand(state);
  const t = roll < config.bruteShare ? 2 : roll < config.bruteShare + config.runnerShare ? 1 : 0;
  const lane = pickLane(state, config.laneWeights);
  const [lo, hi] = mobLaneBounds(lane);
  state.red.push({
    u: Math.min(hi, Math.max(lo, MOB_LANES[lane] + (nextRand(state) - 0.5) * 1.8)),
    v: MOB_LANE_LENGTH - 0.6,
    w: (nextRand(state) - 0.5) * 0.35, g: 0, t, hp: t === 2 ? 4 : 1, l: lane,
  });
}
const RED_SPEEDS = [RED_SPEED, 3.1, 0.95];
const RED_BASE_DAMAGE = [1, 1, 3];

// One fixed simulation step. Deterministic for a given state and cannon aim:
// the same seed and inputs always produce the same crowd and outcome.
export function simulateMobStep(state, dt, cannonU = 0) {
  if (state.phase !== 'playing') return state;
  const config = mobStageConfig(state.stage);
  const step = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.05);
  state.time += step;
  const aim = Math.min(4.2, Math.max(-4.2, Number.isFinite(cannonU) ? cannonU : 0));

  state.emitAcc += (config.blueRate + state.upgrades.rate * 0.8) * step;
  while (state.emitAcc >= 1) {
    state.emitAcc -= 1;
    spawn(state, state.blue, aim + (nextRand(state) - 0.5) * 0.5, 0.2, MOB_BLUE_CAP);
  }
  state.enemyAcc += config.enemyRate * step;
  while (state.enemyAcc >= 1) {
    state.enemyAcc -= 1;
    spawnRed(state, config);
  }

  // Blue crowd runs south, multiplying at gates it crosses.
  const blueNext = [];
  for (const unit of state.blue) {
    const prevV = unit.v;
    unit.v += BLUE_SPEED * step;
    unit.l ??= mobLaneForAim(unit.u);
    const [laneLo, laneHi] = mobLaneBounds(unit.l);
    unit.u = Math.min(laneHi, Math.max(laneLo, unit.u + unit.w * step));
    let alive = true;
    for (let row = 0; row < GATE_ROWS.length; row++) {
      if (!(unit.g & (1 << row)) && prevV < GATE_ROWS[row] && unit.v >= GATE_ROWS[row]) {
        unit.g |= 1 << row;
        const gate = config.gates[row][unit.l];
        // A division gate thins the crowd: each unit survives with
        // probability 1/value, matching applyGate on the whole crowd.
        if (row === GATE_ROWS.length - 1 && gate.op === 'mul' && gate.value >= 8)
          state.events.push({ type: 'bigGate', u: unit.u, v: unit.v, value: gate.value, row, lane: unit.l });
        const copies = gate.op === 'div'
          ? (nextRand(state) < 1 / gate.value ? 1 : 0)
          : applyGate(1, gate);
        if (copies === 0) alive = false;
        else {
          for (let i = 1; i < copies && blueNext.length < MOB_BLUE_CAP; i++)
            blueNext.push({
              u: Math.min(laneHi, Math.max(laneLo, unit.u + (nextRand(state) - 0.5) * 2.2)),
              v: unit.v - nextRand(state) * 0.3, w: (nextRand(state) - 0.5) * 0.35,
              g: unit.g, t: 0, hp: 1, l: unit.l,
            });
        }
      }
    }
    if (!alive) continue;
    if (unit.v >= MOB_LANE_LENGTH - 0.7) {
      state.bossHp = Math.max(0, state.bossHp - (1 + state.upgrades.power));
      // Boss-hit combo: a steady stream pays bonus coins every 50 hits.
      state.combo = state.time - state.comboAt < 2 ? state.combo + 1 : 1;
      state.comboAt = state.time;
      if (state.combo % 50 === 0) {
        state.coins += 5;
        state.events.push({ type: 'combo', combo: state.combo });
      }
      continue;
    }
    blueNext.push(unit);
  }
  state.blue = blueNext.slice(0, MOB_BLUE_CAP);

  // Red crowd pushes north toward the cannon line.
  const redNext = [];
  for (const unit of state.red) {
    unit.v -= RED_SPEEDS[unit.t ?? 0] * step;
    unit.l ??= mobLaneForAim(unit.u);
    const [redLo, redHi] = mobLaneBounds(unit.l);
    unit.u = Math.min(redHi, Math.max(redLo, unit.u + unit.w * step));
    if (unit.v <= 0.25) {
      state.baseHp = Math.max(0, state.baseHp - RED_BASE_DAMAGE[unit.t ?? 0]);
      state.events.push({ type: 'baseHit', u: unit.u });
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
          // A brute soaks several blue units before it falls.
          foe.hp = (foe.hp ?? 1) - 1;
          if (foe.hp <= 0) deadRed.add(foe);
          return false;
        }
      }
    }
    return true;
  });
  if (deadRed.size) state.red = state.red.filter(unit => !deadRed.has(unit));

  // Boss boulder slam: telegraphed warning, then an AoE that clears blue
  // units around the target. Aim away from the ring or lose the crowd.
  const attack = state.attack;
  if (attack.warnAt === null && state.time >= attack.nextAt) {
    attack.warnAt = state.time;
    attack.u = MOB_LANES[pickLane(state, config.laneWeights)] + (nextRand(state) - 0.5) * 1.2;
    attack.v = 7 + nextRand(state) * 10;
    state.events.push({ type: 'slamWarn', u: attack.u, v: attack.v });
  } else if (attack.warnAt !== null && state.time >= attack.warnAt + 1.1) {
    const before = state.blue.length;
    state.blue = state.blue.filter(unit =>
      (unit.u - attack.u) ** 2 + (unit.v - attack.v) ** 2 > 1.7 ** 2);
    state.events.push({ type: 'slam', u: attack.u, v: attack.v, killed: before - state.blue.length });
    attack.warnAt = null;
    attack.nextAt = state.time + config.slamEvery;
  }
  if (state.events.length > 40) state.events.splice(0, state.events.length - 40);

  if (state.bossHp <= 0) {
    state.phase = 'cleared';
    state.clears++;
    state.coins += config.reward;
    state.events.push({ type: 'cleared', reward: config.reward });
  } else if (state.baseHp <= 0) {
    state.phase = 'lost';
    state.events.push({ type: 'lost' });
  }
  return state;
}

export function mobStartStageNumber(state) {
  if (!state || state.phase === 'playing') return null;
  return state.phase === 'cleared' ? state.stage + 1 : state.stage;
}

export function startMobStage(state, stage = state.stage) {
  const fresh = createMobState(stage, state.coins, state.clears, state.upgrades);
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
  let accumulator = 0, stateClock = 0, aimClock = 0, boardClock = 0;
  // What this screen renders. On the host it mirrors the simulation; on a
  // guest it lerps toward the host's packed positions.
  let viewBlue = [], viewRed = [];

  const laneZ = v => z + CANNON_Z - v;
  const laneX = u => x + CX + u;

  // Arena floor, rails and end wall. The lane itself stays walkable so a
  // visitor can stand in the crowd; the rails keep the arena readable.
  const sand = material(0xd8b98a);
  box(CX, 0.02, CANNON_Z - MOB_LANE_LENGTH / 2 - 1, 11.4, 0.04, MOB_LANE_LENGTH + 5.5, sand);
  // Three painted lanes (left blue / centre purple / right orange), with
  // chevrons pointing at the boss so the choice reads from the deck.
  const LANE_COLORS = [0x2f7fe0, 0x9b4de8, 0xf08a24];
  const flames = [];
  MOB_LANES.forEach((u, lane) => {
    box(CX + u, 0.045, CANNON_Z - MOB_LANE_LENGTH / 2, 3.25, 0.03, MOB_LANE_LENGTH + 1.6,
      material(lane === 1 ? 0xe3c298 : 0xeccfa3));
    for (const edge of [-1.58, 1.58])
      box(CX + u + edge, 0.065, CANNON_Z - MOB_LANE_LENGTH / 2, 0.09, 0.02, MOB_LANE_LENGTH + 1.6,
        material(LANE_COLORS[lane]));
    for (let v = 2.2; v < MOB_LANE_LENGTH - 1; v += 3.1) {
      for (const side of [-1, 1]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.025, 0.16),
          new THREE.MeshBasicMaterial({ color: LANE_COLORS[lane], transparent: true, opacity: 0.55 }));
        arm.position.set(laneX(u) + side * 0.27, 0.075, laneZ(v));
        arm.rotation.y = side * 0.7;
        group.add(arm);
      }
    }
  });
  // Glowing divider strips between lanes, studded with marker orbs.
  for (const u of [-1.7, 1.7]) {
    box(CX + u, 0.09, CANNON_Z - MOB_LANE_LENGTH / 2, 0.12, 0.1, MOB_LANE_LENGTH + 1.2, material(0x39424e));
    for (let i = 0; i <= 7; i++) {
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8),
        new THREE.MeshStandardMaterial({ color: 0xffd54f, emissive: 0xffb300, emissiveIntensity: 0.9 }));
      orb.position.set(laneX(u), 0.22, laneZ(i * MOB_LANE_LENGTH / 7));
      group.add(orb);
    }
  }
  // Side banners and torches flanking the boss end.
  for (const side of [-1, 1]) {
    for (const v of [3, 10.5, 18]) {
      box(CX + side * 5.95, 1.5, CANNON_Z - v, 0.12, 3, 0.12, wood);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 1.5),
        new THREE.MeshStandardMaterial({ color: side < 0 ? 0x2470c8 : 0xe03a2f, side: THREE.DoubleSide, roughness: 0.8 }));
      flag.position.set(laneX(side * 5.5), 2.15, laneZ(v));
      flag.rotation.y = Math.PI / 2;
      group.add(flag);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.55, 10),
        new THREE.MeshStandardMaterial({ color: 0xffa726, emissive: 0xff6d00, emissiveIntensity: 1.6 }));
      flame.position.set(laneX(side * 5.95), 3.25, laneZ(v));
      group.add(flame);
      flames.push(flame);
    }
  }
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
  // One coloured pad per lane: stand on a pad to fire down that lane.
  MOB_LANES.forEach((u, lane) => {
    box(CX + u, 0.095, (DECK.minZ + DECK.maxZ) / 2, 3.1, 0.02, DECK.maxZ - DECK.minZ - 0.25,
      material([0x2f7fe0, 0x9b4de8, 0xf08a24][lane]));
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.02, 0.14),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }));
      arm.position.set(laneX(u) + side * 0.24, 0.115, z + (DECK.minZ + DECK.maxZ) / 2);
      arm.rotation.y = side * 0.7;
      group.add(arm);
    }
  });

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
  for (const side of [-1, 1]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.16, 18), material(0x39424e));
    wheel.position.set(side * 0.62, 0.34, 0.15);
    wheel.rotation.z = Math.PI / 2;
    cannon.add(wheel);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.2, 12), material(0xffd54f));
    hub.position.copy(wheel.position);
    hub.rotation.z = Math.PI / 2;
    cannon.add(hub);
  }
  const cannonStripe = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.05, 8, 20), material(0xffd54f));
  cannonStripe.position.set(0, 0.62, -0.18);
  cannonStripe.rotation.x = Math.PI / 2.6;
  cannon.add(cannonStripe);
  cannon.position.set(laneX(0), 0.05, z + CANNON_Z + 0.4);
  group.add(cannon);
  colliders.push({
    minX: x + CX - 4.6, maxX: x + CX + 4.6,
    minZ: z + CANNON_Z - 0.1, maxZ: z + CANNON_Z + 0.9, topY: 0.55,
  });

  // Gold boss at the far end with a floating HP plate.
  const boss = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: 0xf2b83b, metalness: 0.65, roughness: 0.3, emissive: 0x6b4400, emissiveIntensity: 0.35 });
  const platform = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.6, 0.32, 28), material(0x5d4037));
  platform.position.y = 0.16;
  boss.add(platform);
  const platformTrim = new THREE.Mesh(new THREE.TorusGeometry(2.32, 0.07, 8, 36), gold);
  platformTrim.position.y = 0.32;
  platformTrim.rotation.x = Math.PI / 2;
  boss.add(platformTrim);
  const cape = new THREE.Mesh(new THREE.ConeGeometry(1.5, 2.9, 20, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x8e1f1f, side: THREE.DoubleSide, roughness: 0.85 }));
  cape.position.set(0, 1.55, -0.55);
  boss.add(cape);
  const bossBody = new THREE.Mesh(new THREE.SphereGeometry(1.25, 24, 18), gold);
  bossBody.position.y = 1.65;
  bossBody.scale.y = 1.15;
  boss.add(bossBody);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.82, 20, 14),
    new THREE.MeshStandardMaterial({ color: 0xffe082, metalness: 0.4, roughness: 0.45 }));
  belly.position.set(0, 1.35, 0.72);
  belly.scale.set(1, 1.1, 0.62);
  boss.add(belly);
  const belt = new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.13, 10, 28), material(0x4e342e));
  belt.position.y = 1.02;
  belt.rotation.x = Math.PI / 2;
  boss.add(belt);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 0.12),
    new THREE.MeshStandardMaterial({ color: 0xffd54f, emissive: 0xffb300, emissiveIntensity: 0.7 }));
  buckle.position.set(0, 1.02, 1.12);
  boss.add(buckle);
  const bossArms = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 1.2, 2.05, 0.2);
    const arm = new THREE.Mesh(new THREE.SphereGeometry(0.52, 16, 12), gold);
    arm.position.set(side * 0.42, -0.42, 0.08);
    shoulder.add(arm);
    const fist = new THREE.Mesh(new THREE.SphereGeometry(0.38, 14, 10), gold);
    fist.position.set(side * 0.62, -0.95, 0.22);
    shoulder.add(fist);
    boss.add(shoulder);
    bossArms.push({ shoulder, side });
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), material(0x20242a));
    eye.position.set(side * 0.42, 2.18, 1.1);
    boss.add(eye);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff }));
    glint.position.set(side * 0.42 + 0.05, 2.26, 1.22);
    boss.add(glint);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.09, 0.08), material(0x4e342e));
    brow.position.set(side * 0.44, 2.42, 1.08);
    brow.rotation.z = -side * 0.45;
    boss.add(brow);
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 10), gold);
    foot.position.set(side * 0.72, 0.42, 0.55);
    foot.scale.set(1, 0.62, 1.35);
    boss.add(foot);
  }
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.06, 8, 18, Math.PI), material(0x4e342e));
  mouth.position.set(0, 1.78, 1.16);
  mouth.rotation.z = Math.PI;
  boss.add(mouth);
  const crownBand = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.8, 0.3, 20, 1, true), gold);
  crownBand.position.y = 3.02;
  boss.add(crownBand);
  [0xe84a4a, 0x54a8e8, 0x37b24d, 0x9b4de8, 0xe84a4a].forEach((color, i) => {
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.13),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.8 }));
    const angle = (i - 2) * 0.55;
    gem.position.set(Math.sin(angle) * 0.76, 3.02, Math.cos(angle) * 0.76);
    boss.add(gem);
  });
  for (let i = -2; i <= 2; i++) {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.55, 8), gold);
    spike.position.set(i * 0.42, 3.38 - Math.abs(i) * 0.12, 0);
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
  hpPlate.position.set(x + CX, 4.25, laneZ(MOB_LANE_LENGTH + 0.9));
  group.add(hpPlate);
  const drawHp = () => {
    hctx.clearRect(0, 0, 512, 128);
    hctx.fillStyle = 'rgba(24,20,16,0.85)';
    hctx.fillRect(56, 14, 400, 100);
    hctx.strokeStyle = '#ffd54f'; hctx.lineWidth = 6; hctx.strokeRect(56, 14, 400, 100);
    const maxHp = mobStageConfig(state.stage).bossHp;
    hctx.fillStyle = '#37474f'; hctx.fillRect(76, 84, 360, 18);
    hctx.fillStyle = state.bossHp / maxHp > 0.3 ? '#66bb6a' : '#e84a4a';
    hctx.fillRect(76, 84, 360 * Math.max(0, Math.min(1, state.bossHp / maxHp)), 18);
    hctx.fillStyle = '#ffd54f'; hctx.font = 'bold 56px sans-serif';
    hctx.textAlign = 'center'; hctx.textBaseline = 'middle';
    hctx.fillText(String(state.bossHp), 256, 50);
    hpTexture.needsUpdate = true;
  };

  // Multiplier gates: translucent panels with big labels, rebuilt per stage.
  const gateGroup = new THREE.Group();
  group.add(gateGroup);
  const gateLabel = gate => gate.op === 'mul' ? '×' + gate.value
    : gate.op === 'div' ? '÷' + gate.value
    : gate.op === 'add' ? '+' + gate.value : '−' + gate.value;
  let gatePanels = [];
  let gateFlash = null;
  const drawGates = () => {
    while (gateGroup.children.length) {
      const child = gateGroup.children.pop();
      child.geometry?.dispose?.();
      child.material?.map?.dispose?.();
      child.material?.dispose?.();
    }
    const config = mobStageConfig(state.stage);
    gatePanels = GATE_ROWS.map(() => []);
    GATE_ROWS.forEach((v, row) => {
      config.gates[row].forEach((gate, lane) => {
        const good = gate.op === 'mul' && gate.value >= 4;
        const bad = gate.op === 'div';
        const color = bad ? 0xe84a4a : good ? 0x9b4de8 : 0x37b24d;
        const u = MOB_LANES[lane];
        const panel = new THREE.Mesh(
          new THREE.PlaneGeometry(3.15, 1.55),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false })
        );
        panel.position.set(laneX(u), 0.88, laneZ(v));
        gateGroup.add(panel);
        gatePanels[row][lane] = panel;
        // Frame: top beam in the lane colour, posts at the lane edges.
        const beam = new THREE.Mesh(new THREE.BoxGeometry(3.35, 0.16, 0.14),
          material([0x2f7fe0, 0x9b4de8, 0xf08a24][lane]));
        beam.position.set(laneX(u), 1.74, laneZ(v));
        gateGroup.add(beam);
        const canvas = document.createElement('canvas');
        canvas.width = 384; canvas.height = 190;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.save();
        ctx.beginPath(); ctx.rect(0, 0, 384, 190); ctx.clip();
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        for (let i = -3; i < 9; i++) {
          ctx.save(); ctx.translate(i * 64, 0); ctx.rotate(0.5);
          ctx.fillRect(0, -80, 26, 380); ctx.restore();
        }
        ctx.restore();
        ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 8;
        ctx.strokeRect(6, 6, 372, 178);
        ctx.fillStyle = '#ffffff'; ctx.font = 'bold 112px sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 12;
        ctx.fillText(gateLabel(gate), 192, 100);
        const label = new THREE.Mesh(
          new THREE.PlaneGeometry(2.15, 1.06),
          new THREE.MeshBasicMaterial({ map: staticCanvasTexture(canvas), transparent: true, side: THREE.DoubleSide })
        );
        label.position.set(laneX(u), 0.95, laneZ(v) + 0.03);
        gateGroup.add(label);
      });
      for (const edge of [-5.05, -1.7, 1.7, 5.05]) {
        const postMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.85, 10), material(0x39424e));
        postMesh.position.set(laneX(edge), 0.92, laneZ(v));
        gateGroup.add(postMesh);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8),
          new THREE.MeshStandardMaterial({ color: 0xffd54f, emissive: 0xffb300, emissiveIntensity: 0.7 }));
        cap.position.set(laneX(edge), 1.9, laneZ(v));
        gateGroup.add(cap);
      }
    });
  };

  // Stage board and start pedestal flanking the entrance, facing the campus.
  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = 640; boardCanvas.height = 500;
  const bctx = boardCanvas.getContext('2d', { willReadFrequently: true });
  const boardTexture = new THREE.CanvasTexture(boardCanvas);
  boardTexture.colorSpace = THREE.SRGBColorSpace;
  const drawBoard = () => {
    const config = mobStageConfig(state.stage);
    bctx.fillStyle = 'rgba(18,26,40,0.94)';
    bctx.fillRect(0, 0, 640, 500);
    bctx.strokeStyle = state.phase === 'cleared' ? '#ffd600' : state.phase === 'lost' ? '#e84a4a' : '#54a8e8';
    bctx.lineWidth = 8; bctx.strokeRect(10, 10, 620, 480);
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
    const laneName = ['left', 'center', 'right'][mobLaneForAim(cannonU)];
    bctx.font = 'bold 30px sans-serif';
    bctx.fillStyle = [ '#83c5ff', '#d0a4ff', '#ffba75' ][mobLaneForAim(cannonU)];
    bctx.fillText(text('mob.selectedLane', { lane: text('mob.lane.' + laneName) }), 320, 294, 600);
    bctx.font = '28px sans-serif'; bctx.fillStyle = '#cfd8dc';
    bctx.fillText(text('mob.howto'), 320, 322, 600);
    bctx.fillText(text('mob.nextReward', { reward: config.reward }), 320, 364, 600);
    bctx.fillStyle = '#ffd54f'; bctx.font = 'bold 30px sans-serif';
    bctx.fillText(text('mob.kind.' + config.kind) +
      (state.combo >= 10 ? '　' + text('mob.combo', { combo: state.combo }) : ''), 320, 412, 600);
    bctx.font = '27px sans-serif'; bctx.fillStyle = '#cfd8dc';
    bctx.fillText(Object.keys(MOB_UPGRADES).map(key =>
      text('mob.upgrade.' + key) + ' Lv' + state.upgrades[key] +
      (state.upgrades[key] >= 20 ? ' MAX' : ' (' + mobUpgradeCost(key, state.upgrades[key]) + ')')).join('　'), 320, 458, 600);
    boardTexture.needsUpdate = true;
    drawHp();
    if (typeof drawUpgradeLabels === 'function') drawUpgradeLabels();
  };
  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9, 1.48),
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

  // Upgrade pedestals in a row beside the start button: power / rate / base.
  // Labels redraw with level and cost; anyone can buy, the host decides.
  const upgradeColors = { power: 0xe84a4a, rate: 0x54a8e8, base: 0x37b24d };
  const upgradeLabels = {};
  Object.keys(MOB_UPGRADES).forEach((key, i) => {
    const px = CX + 1.1 + i * 1.5, pz = pedestalZ;
    const postMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 0.8, 12), wood);
    postMesh.position.set(x + px, 0.4, z + pz);
    group.add(postMesh);
    const button = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 18, 12),
      new THREE.MeshStandardMaterial({ color: upgradeColors[key], emissive: upgradeColors[key], emissiveIntensity: 0.55, roughness: 0.35 }));
    button.position.set(x + px, 0.92, z + pz);
    group.add(button);
    colliders.push({
      minX: x + px - 0.2, maxX: x + px + 0.2, minZ: z + pz - 0.2, maxZ: z + pz + 0.2, topY: 0.9,
    });
    const canvas = document.createElement('canvas');
    canvas.width = 320; canvas.height = 150;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(1.05, 0.49),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide }));
    label.position.set(x + px, 1.45, z + pz);
    group.add(label);
    upgradeLabels[key] = () => {
      const maxed = state.upgrades[key] >= 20;
      const cost = maxed ? Infinity : mobUpgradeCost(key, state.upgrades[key]);
      ctx.clearRect(0, 0, 320, 150);
      ctx.fillStyle = 'rgba(18,26,40,0.9)'; ctx.fillRect(10, 10, 300, 130);
      ctx.strokeStyle = maxed ? '#8a9ba3' : state.coins >= cost ? '#ffd54f' : '#546e7a';
      ctx.lineWidth = 5; ctx.strokeRect(10, 10, 300, 130);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold 44px sans-serif';
      ctx.fillText(text('mob.upgrade.' + key) + ' Lv' + state.upgrades[key], 160, 66);
      ctx.fillStyle = maxed ? '#b0bec5' : state.coins >= cost ? '#ffd54f' : '#90a4ae'; ctx.font = 'bold 40px sans-serif';
      ctx.fillText(maxed ? text('mob.max') : cost + ' ' + text('mob.coins'), 160, 118);
      texture.needsUpdate = true;
    };
    exhibit('ai-test-mob-upgrade-' + key, () => state.upgrades[key] >= 20 ? null : ({
      target: { x: x + px, z: z + pz },
      reach: 1.0,
      name: text('mob.upgrade.' + key),
      verb: text('mob.buy', { cost: mobUpgradeCost(key, state.upgrades[key]) }),
      run: () => {
        if (isHost()) { if (buyMobUpgrade(state, key)) { drawBoard(); broadcast(); } }
        else if (connected()) hooks.emit('multiplayer:send', 'mob:buy', { key });
      },
    }));
  });
  const drawUpgradeLabels = () => { for (const draw of Object.values(upgradeLabels)) draw(); };

  // Crowds: one instanced capsule mesh per side.
  const crowdGeo = new THREE.CapsuleGeometry(0.14, 0.3, 3, 8);
  const blueMesh = new THREE.InstancedMesh(crowdGeo, new THREE.MeshStandardMaterial({ color: 0x2f7fe0, roughness: 0.55 }), MOB_BLUE_CAP);
  const redMesh = new THREE.InstancedMesh(crowdGeo, new THREE.MeshStandardMaterial({ color: 0xe03a2f, roughness: 0.55 }), MOB_RED_CAP);
  blueMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  redMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // Heads ride on the bodies: blue helmets, red hoods, big brute heads.
  const headGeo = new THREE.SphereGeometry(0.155, 10, 8);
  const blueHeads = new THREE.InstancedMesh(headGeo,
    new THREE.MeshStandardMaterial({ color: 0xffd9a0, roughness: 0.6 }), MOB_BLUE_CAP);
  const redHeads = new THREE.InstancedMesh(headGeo,
    new THREE.MeshStandardMaterial({ color: 0xffb59d, roughness: 0.6 }), MOB_RED_CAP);
  blueHeads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  redHeads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(blueMesh, redMesh, blueHeads, redHeads);
  const BLUE_SHADES = [new THREE.Color(0x2f7fe0), new THREE.Color(0x54a8e8), new THREE.Color(0x1f5fb8), new THREE.Color(0x37b6d9)];
  const dummy = new THREE.Object3D();
  const RED_COLORS = [new THREE.Color(0xe03a2f), new THREE.Color(0xff8a3d), new THREE.Color(0x8e1f1f)];
  const RED_SCALES = [1, 0.78, 1.65];
  const renderCrowd = (mesh, heads, list, phase) => {
    const count = Math.min(list.length, mesh.instanceMatrix.count);
    for (let i = 0; i < count; i++) {
      const unit = list[i];
      const scale = phase === 0 ? 1 + state.upgrades.power * 0.06 : RED_SCALES[unit.t ?? 0];
      const bounce = Math.abs(Math.sin(clock * 9 + i * 1.7 + phase)) * (state.phase === 'cleared' ? 0.22 : 0.09);
      dummy.position.set(laneX(unit.u), 0.32 * scale + bounce, laneZ(unit.v));
      dummy.rotation.set(0.18, phase === 0 ? Math.PI : 0, Math.sin(clock * 9 + i * 1.7 + phase) * 0.12);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, phase === 0 ? BLUE_SHADES[i % BLUE_SHADES.length] : RED_COLORS[unit.t ?? 0]);
      dummy.position.y += 0.52 * scale;
      dummy.rotation.set(0, phase === 0 ? Math.PI : 0, Math.sin(clock * 9 + i * 1.7 + phase) * 0.1);
      dummy.updateMatrix();
      heads.setMatrixAt(i, dummy.matrix);
    }
    dummy.scale.setScalar(1);
    mesh.count = count;
    heads.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };

  // Particle bursts for gates, slams, clears and buys (local rendering of
  // simulation events; guests get the same events over the state broadcast).
  const FX_CAP = 360;
  const fxMesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.07, 6, 5),
    new THREE.MeshBasicMaterial({ color: 0xffffff }), FX_CAP);
  fxMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  fxMesh.frustumCulled = false;
  group.add(fxMesh);
  let fx = [];
  const burst = (u, v, color, count = 18, power = 1) => {
    for (let i = 0; i < count && fx.length < FX_CAP; i++) {
      const angle = Math.random() * Math.PI * 2, speed = (0.6 + Math.random() * 1.8) * power;
      fx.push({
        x: laneX(u), y: 0.5, z: laneZ(v),
        vx: Math.cos(angle) * speed, vy: 1.6 + Math.random() * 2.2 * power, vz: Math.sin(angle) * speed,
        life: 0.7 + Math.random() * 0.5, color: new THREE.Color(color),
      });
    }
  };
  const nearArena = () => {
    const p = localPlayer?.group?.position;
    if (!p) return true;
    return (p.x - (x + CX)) ** 2 + (p.z - (z - 80)) ** 2 < 30 ** 2;
  };
  const tone = (frequency, gain, duration, type = 'sine') => {
    if (nearArena()) host.plugins.get('audio')?.playTone?.({ frequency, gain, duration, type });
  };
  let lastGateSound = -Infinity;
  const handleEvent = event => {
    if (!event) return;
    if (event.type === 'bigGate') {
      burst(event.u, event.v, 0xc77dff, 22, 1.2);
      if (Number.isFinite(event.row) && Number.isFinite(event.lane))
        gateFlash = { row: event.row, lane: event.lane, at: clock };
      if (clock - lastGateSound > 0.4) { lastGateSound = clock; tone(660 + Math.min(660, event.value * 6), 0.05, 0.18, 'triangle'); }
    } else if (event.type === 'slamWarn') {
      tone(196, 0.06, 0.5, 'sawtooth');
    } else if (event.type === 'slam') {
      burst(event.u, event.v, 0xffb300, 42, 1.8);
      burst(event.u, event.v, 0x8d6e63, 26, 1.2);
      tone(72, 0.16, 0.45, 'sine');
    } else if (event.type === 'baseHit') {
      burst(event.u, 0.3, 0xe84a4a, 8, 0.8);
      tone(140, 0.05, 0.15, 'square');
    } else if (event.type === 'combo') {
      burst(0, MOB_LANE_LENGTH - 1, 0xffd54f, 30, 1.4);
      tone(880, 0.06, 0.2, 'triangle');
      setTimeout(() => tone(1320, 0.06, 0.25, 'triangle'), 90);
    } else if (event.type === 'cleared') {
      for (let i = 0; i < 5; i++) burst(-4 + i * 2, MOB_LANE_LENGTH - 2 - i, [0xffd54f, 0x54a8e8, 0x9b4de8][i % 3], 36, 1.7);
      [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.08, 0.35, 'triangle'), i * 110));
    } else if (event.type === 'lost') {
      tone(220, 0.09, 0.6, 'sawtooth');
      setTimeout(() => tone(147, 0.09, 0.8, 'sawtooth'), 180);
    } else if (event.type === 'buy') {
      tone(1046, 0.07, 0.15, 'triangle');
      setTimeout(() => tone(1568, 0.07, 0.2, 'triangle'), 80);
    }
  };

  // Boss slam telegraph: warning ring on the lane plus a falling boulder.
  const warnRing = new THREE.Mesh(
    new THREE.RingGeometry(1.45, 1.7, 40),
    new THREE.MeshBasicMaterial({ color: 0xe84a4a, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
  warnRing.rotation.x = -Math.PI / 2;
  warnRing.visible = false;
  group.add(warnRing);
  const warnDisc = new THREE.Mesh(
    new THREE.CircleGeometry(1.45, 36),
    new THREE.MeshBasicMaterial({ color: 0xe84a4a, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
  warnDisc.rotation.x = -Math.PI / 2;
  warnDisc.visible = false;
  group.add(warnDisc);
  const boulder = new THREE.Mesh(
    new THREE.SphereGeometry(0.55, 14, 10),
    new THREE.MeshStandardMaterial({ color: 0x6d4c41, roughness: 0.9 }));
  boulder.visible = false;
  group.add(boulder);

  const localAim = () => {
    const p = localPlayer?.group?.position;
    if (!p) return null;
    const lx = p.x - x, lz = p.z - z;
    if (lx < DECK.minX || lx > DECK.maxX || lz < DECK.minZ || lz > DECK.maxZ) return null;
    return Math.min(4.2, Math.max(-4.2, lx - CX));
  };

  const pack = list => list.map(unit => Math.round((unit.u + 5) * 20) * 512 + Math.round(unit.v * 20));
  const packRed = list => list.map(unit =>
    (Math.round((unit.u + 5) * 20) * 512 + Math.round(unit.v * 20)) * 4 + (unit.t ?? 0));
  const unpack = packed => (Array.isArray(packed) ? packed : []).map(code => ({
    u: Math.floor(code / 512) / 20 - 5,
    v: (code % 512) / 20,
  }));
  const unpackRed = packed => (Array.isArray(packed) ? packed : []).map(code => ({
    u: Math.floor(code / 2048) / 20 - 5,
    v: (Math.floor(code / 4) % 512) / 20,
    t: code % 4,
  }));

  const pendingEvents = [];
  const broadcast = () => {
    if (!connected() || !isHost()) return;
    hooks.emit('multiplayer:send', 'mob:state', {
      stage: state.stage, phase: state.phase, bossHp: state.bossHp, baseHp: state.baseHp,
      coins: state.coins, clears: state.clears, cannonU,
      upgrades: state.upgrades, combo: state.combo, time: state.time,
      attack: state.attack, ev: pendingEvents.splice(0),
      blue: pack(state.blue), red: packRed(state.red),
    });
  };

  const beginStage = stage => {
    accumulator = 0;
    state = startMobStage(state, stage);
    drawGates();
    drawBoard();
    broadcast();
  };
  const requestStart = () => {
    const next = mobStartStageNumber(state);
    if (next === null) return;
    if (isHost()) beginStage(next);
    else if (connected()) hooks.emit('multiplayer:send', 'mob:start', {});
  };

  exhibit('ai-test-mob-start', () => {
    if (state.phase === 'playing') return null;
    return {
      target: { x: x + pedestalX, z: z + pedestalZ },
      reach: 1.0,
      name: text('mob.title'),
      verb: state.phase === 'cleared' ? text('mob.nextStage')
        : state.phase === 'ready' ? text('mob.start') : text('mob.retry'),
      run: requestStart,
    };
  });

  hooks.on('multiplayer:event', (name, data, { id }) => {
    if (!connected()) return;
    if (isHost()) {
      if (!mp().members().includes(id)) return;
      if (name === 'mob:start') requestStart();
      else if (name === 'mob:buy' && MOB_UPGRADES[data?.key]) {
        if (buyMobUpgrade(state, data.key)) { drawBoard(); broadcast(); }
      }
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
        upgrades: normalizeMobUpgrades(data.upgrades),
        combo: data.combo ?? 0, time: data.time ?? state.time,
        attack: data.attack ?? state.attack,
      };
      for (const event of data.ev ?? []) handleEvent(event);
      cannonU = Number.isFinite(data.cannonU) ? data.cannonU : cannonU;
      viewBlue = unpack(data.blue);
      viewRed = unpackRed(data.red);
      if (stageChanged) drawGates();
      drawBoard();
    }
  });

  hooks.on('frame', dt => {
    if (!group.visible) return;
    // Keep the simulation close to real time when a device briefly drops frames.
    // The fixed-step loop below catches up without one oversized physics step.
    const step = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.25);
    clock += step;

    if (isHost()) {
      const aim = localAim();
      if (aim !== null) cannonU = aim;
      else if (guestAim !== null && clock - guestAimAt < 1.5) cannonU = guestAim;
      if (state.phase === 'playing') {
        accumulator += step;
        let guard = 0;
        while (accumulator >= 1 / 30 && guard++ < 8) {
          simulateMobStep(state, 1 / 30, cannonU);
          accumulator -= 1 / 30;
          if (state.phase !== 'playing') {
            accumulator = 0;
            drawBoard();
            broadcast();
            break;
          }
        }
      }
      for (const event of state.events.splice(0)) { handleEvent(event); pendingEvents.push(event); }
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

    const warning = state.phase === 'playing' && state.attack?.warnAt !== null && state.attack?.warnAt !== undefined;
    // The cannon snaps to the chosen lane centre and recoils as it fires.
    const laneTargetX = laneX(MOB_LANES[mobLaneForAim(cannonU)]);
    cannon.position.x += (laneTargetX - cannon.position.x) * Math.min(1, step * 10);
    cannon.position.z = z + CANNON_Z + 0.4 +
      (state.phase === 'playing' ? Math.max(0, Math.sin(clock * 11)) * 0.07 : 0);
    muzzle.material.emissiveIntensity = state.phase === 'playing' ? 0.9 + Math.sin(clock * 14) * 0.35 : 0.35;
    for (const { shoulder, side } of bossArms) {
      const raised = warning ? 2.4 : state.phase === 'cleared' ? 2.8 : 0.25 + Math.sin(clock * 2.2 + side) * 0.18;
      shoulder.rotation.z += (side * raised - shoulder.rotation.z) * Math.min(1, step * 7);
    }
    flames.forEach((flame, i) => {
      const flicker = 1 + Math.sin(clock * 11 + i * 2.3) * 0.18;
      flame.scale.set(flicker, 1 + Math.sin(clock * 13 + i) * 0.25, flicker);
    });
    gatePanels.flat().forEach(panel => { if (panel) panel.material.opacity = 0.32; });
    if (gateFlash && clock - gateFlash.at < 0.45) {
      const panel = gatePanels[gateFlash.row]?.[gateFlash.lane];
      if (panel) panel.material.opacity = 0.32 + 0.5 * (1 - (clock - gateFlash.at) / 0.45);
    }
    startButton.material.emissiveIntensity = state.phase === 'playing' ? 0.15 : 0.75 + Math.sin(clock * 5) * 0.3;
    boss.position.y = state.phase === 'cleared' ? Math.abs(Math.sin(clock * 6)) * 0.25 : Math.sin(clock * 2) * 0.05;
    boss.rotation.y = Math.sin(clock * 0.8) * 0.14;
    // Slam telegraph from the shared attack state (host sim / guest copy).
    const attack = state.attack;
    warnRing.visible = warning;
    warnDisc.visible = warning;
    boulder.visible = warning;
    if (warning) {
      const progress = Math.min(1, Math.max(0, (state.time - attack.warnAt) / 1.1));
      warnRing.position.set(laneX(attack.u), 0.09, laneZ(attack.v));
      warnDisc.position.set(laneX(attack.u), 0.085, laneZ(attack.v));
      warnRing.material.opacity = 0.45 + Math.sin(clock * 16) * 0.3;
      boulder.position.set(laneX(attack.u), 6.5 * (1 - progress) + 0.55, laneZ(attack.v));
      boss.position.y += progress * 0.35;
    }
    // Particles.
    fx = fx.filter(p => (p.life -= step) > 0);
    fx.forEach((p, i) => {
      p.vy -= 6.5 * step;
      p.x += p.vx * step; p.y = Math.max(0.07, p.y + p.vy * step); p.z += p.vz * step;
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(Math.min(1, p.life * 2));
      dummy.updateMatrix();
      fxMesh.setMatrixAt(i, dummy.matrix);
      fxMesh.setColorAt(i, p.color);
    });
    dummy.scale.setScalar(1);
    fxMesh.count = fx.length;
    fxMesh.instanceMatrix.needsUpdate = true;
    if (fxMesh.instanceColor) fxMesh.instanceColor.needsUpdate = true;
    renderCrowd(blueMesh, blueHeads, viewBlue, 0);
    renderCrowd(redMesh, redHeads, viewRed, 2.1);
  }, { active: () => group.visible });

  drawGates();
  drawBoard();
}
