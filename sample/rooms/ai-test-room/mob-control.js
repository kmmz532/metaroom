import { staticCanvasTexture } from 'metaroom/canvas-texture.js';
import * as THREE from 'three';

// Mob arena: the crowd-runner from the ads, actually playable. A cannon on the
// deck fires a blue crowd down the track; walking left and right on the
// deck steers the stream continuously, like dragging in the ads.
// Multiplier gates slide side to side and really multiply the crowd, a red
// crowd pushes back and
// trades one-for-one on contact, and whatever survives chews through the gold
// boss's HP. Clearing a stage moves to a harder one (more boss HP, more
// enemies, bigger gates); if the red crowd overruns the base, retry. That
// is the whole game, exactly as the ads show it: no coins, no upgrades.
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
export const MOB_MAX_CANNONS = 5;
const BLUE_SPEED = 3.4;
const RED_SPEED = 1.7;
const GATE_ROWS = [5, 9.5, 14, 18]; // spaced out, with no-gate stretches between

// Gates slide side to side like the ads: the front rows swing a whole lane
// each way, deeper rows less, so which panel a unit meets depends on when
// it arrives and the player keeps re-choosing lanes instead of parking on
// one column. Pure in (row, time) so host, guests and tests agree.
// Panels slide between lane slots like a shell game: hold for a while,
// then every panel in the row glides to the next slot (rows alternate
// direction), so the panel over a lane changes over time and the player
// re-chooses lanes instead of parking on one column. Pure in
// (row, lane, time) so host, guests and tests agree on panel positions.
export function mobGatePanelU(row, lane, time) {
  const t = (Number.isFinite(time) ? time : 0) + row * 1.05; // 開始を待つ間（time 0）は、4列とも止まっている区間に入れる
  const segment = Math.floor(t / 4.4);
  const frac = t / 4.4 - segment;
  const dir = row % 2 === 0 ? 1 : -1;
  const from = ((lane + dir * segment) % 3 + 3) % 3;
  const to = ((from + dir) % 3 + 3) % 3;
  const k0 = Math.min(1, Math.max(0, (frac - 0.72) / 0.28)); // long readable hold, quick glide
  const k = k0 * k0 * (3 - 2 * k0); // smoothstep glide, then hold
  return MOB_LANES[from] + (MOB_LANES[to] - MOB_LANES[from]) * k;
}
export function mobGateOffsetAt(row, lane, time) {
  return mobGatePanelU(row, lane, time) - MOB_LANES[lane];
}
// Which lane's panel is over position u in this row right now.
export function mobGateLaneAt(row, u, time) {
  let best = 0, bestDist = Infinity;
  MOB_LANES.forEach((_, lane) => {
    const dist = Math.abs(mobGatePanelU(row, lane, time) - u);
    if (dist < bestDist) { bestDist = dist; best = lane; }
  });
  return best;
}

const stageConfigCache = new Map();
export function mobStageConfig(stage) {
  const s = Math.max(1, Math.floor(Number.isFinite(stage) ? stage : 1));
  const cached = stageConfigCache.get(s);
  if (cached) return cached;
  const mul = value => ({ op: 'mul', value });
  const none = () => ({ op: 'none', value: 0 });
  const cannon = () => ({ op: 'cannon', value: 1 });
  const upgrade = kind => ({ op: kind, value: 1 });
  // Approved layout, fun first: start small, gates spaced with empty
  // stretches, multipliers mostly x2, the big one only in the last row,
  // and a cannon panel as a rare reward (every other stage, deep in).
  // Rows rotate panel positions by stage so the answer is read, not memorised.
  const bigFinal = mul(Math.min(12, 3 + Math.ceil(s / 2))); // x4 on stage 1, creeping up
  const bonusFinal = s % 3 === 0 ? { op: 'bonus', value: 15 + 5 * s } : mul(2);
  const rows = [
    [mul(2), none(), mul(2)],
    [upgrade('rate'), mul(2), none()],
    [none(), s % 2 === 0 ? cannon() : mul(2), upgrade('speed')],
    [bigFinal, bonusFinal, upgrade('size')],
  ];
  const shift = (s - 1) % 3;
  const gates = rows.map(row => [0, 1, 2].map(i => row[(i + shift) % 3]));
  const bigLane = gates[3].reduce((best, g, i) =>
    g.op === 'mul' && g.value > (gates[3][best]?.value ?? 0) ? i : best, 0);
  const laneWeights = [0, 1, 2].map(lane => lane === bigLane ? 0.38 : 0.31);
  // Boss variants cycle: gold king (balanced), purple horned (floods red
  // crowd, softer body), green brute (huge HP and barricade, slower flood).
  const bossVariant = (s - 1) % 3;
  const config = {
    stage: s, bossVariant,
    bossHp: Math.round(420 * 1.22 ** (s - 1) * [1, 0.85, 1.35][bossVariant] / 10) * 10,
    baseHp: 60,
    blueRate: Math.min(7, 2.6 + (s - 1) * 0.45), // slow trickle at first; gates do the growing
    enemyRate: Math.min(15, (4.2 + (s - 1) * 0.85) * [1, 1.25, 0.85][bossVariant]),
    gates, laneWeights,
    // A barricade with HP blocks the big-multiplier lane before the last
    // gate row: the crowd chews through it one body at a time.
    barrier: { lane: bigLane, hp: Math.round((55 + 35 * (s - 1)) * (bossVariant === 2 ? 1.5 : 1)), v: 16.2 },
  };
  stageConfigCache.set(s, config);
  return config;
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

export function createMobState(stage = 1) {
  const config = mobStageConfig(stage);
  return {
    stage: config.stage, phase: 'ready', time: 0,
    bossHp: config.bossHp, baseHp: config.baseHp, barrierHp: config.barrier.hp,
    blue: [], red: [], events: [], cannons: 1, usedPanels: 0, spawnCount: 0,
    rateMul: 1, speedMul: 1, sizeMul: 1, enemyCannonLane: 1, enemyCannonAt: 0,
    emitAcc: 0, enemyAcc: 0, rng: (config.stage * 2654435761) >>> 0,
  };
}

function nextRand(state) {
  state.rng = (state.rng * 1664525 + 1013904223) >>> 0;
  return state.rng / 4294967296;
}

function spawn(state, list, u, v, cap) {
  if (list.length >= cap) return;
  // Continuous steering: units spawn where the cannon actually points,
  // not snapped to a lane centre, and keep that line down the track.
  const clamped = Math.min(4.9, Math.max(-4.9, u + (nextRand(state) - 0.5) * 0.35));
  list.push({
    u: clamped, v, w: (nextRand(state) - 0.5) * 0.18, g: 0, t: 0, hp: 1,
    l: mobLaneForAim(clamped),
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
function spawnRed(state, config) {
  if (state.red.length >= MOB_RED_CAP) return;
  // Half the red crowd comes out of the enemy cannon, which tracks the
  // player's lane, so camping one lane draws concentrated fire.
  const lane = nextRand(state) < 0.5 ? (state.enemyCannonLane ?? 1) : pickLane(state, config.laneWeights);
  const [lo, hi] = mobLaneBounds(lane);
  state.red.push({
    u: Math.min(hi, Math.max(lo, MOB_LANES[lane] + (nextRand(state) - 0.5) * 1.8)),
    v: MOB_LANE_LENGTH - 0.6,
    w: (nextRand(state) - 0.5) * 0.35, g: 0, t: 0, hp: 1, l: lane,
  });
}

// One fixed simulation step. Deterministic for a given state and cannon aim:
// the same seed and inputs always produce the same crowd and outcome.
export function simulateMobStep(state, dt, cannonU = 0) {
  if (state.phase !== 'playing') return state;
  const config = mobStageConfig(state.stage);
  // Catch up after brief frame drops without one oversized physics step.
    const step = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.25);
  state.time += step;
  const aim = Math.min(MOB_AIM_LIMIT, Math.max(-MOB_AIM_LIMIT, Number.isFinite(cannonU) ? cannonU : 0));
  if (state.time - (state.enemyCannonAt ?? 0) >= 4) {
    state.enemyCannonAt = state.time;
    state.enemyCannonLane = mobLaneForAim(aim);
  }

  state.emitAcc += config.blueRate * (state.cannons ?? 1) * (state.rateMul ?? 1) * step;
  while (state.emitAcc >= 1) {
    state.emitAcc -= 1;
    // Parallel cannons fire side by side around the aim, one stream each.
    const index = (state.spawnCount = (state.spawnCount ?? 0) + 1) % (state.cannons ?? 1);
    const offset = (index - ((state.cannons ?? 1) - 1) / 2) * 0.55;
    spawn(state, state.blue, aim + offset + (nextRand(state) - 0.5) * 0.3, 0.2, MOB_BLUE_CAP);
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
    unit.v += BLUE_SPEED * (state.speedMul ?? 1) * step;
    unit.l = mobLaneForAim(unit.u);
    const laneLo = -4.9, laneHi = 4.9;
    unit.u = Math.min(laneHi, Math.max(laneLo, unit.u + unit.w * step));
    let alive = true;
    for (let row = 0; row < GATE_ROWS.length; row++) {
      if (!(unit.g & (1 << row)) && prevV < GATE_ROWS[row] && unit.v >= GATE_ROWS[row]) {
        unit.g |= 1 << row;
        const gateLane = mobGateLaneAt(row, unit.u, state.time);
        const gate = config.gates[row][gateLane];
        // A division gate thins the crowd: each unit survives with
        // probability 1/value, matching applyGate on the whole crowd.
        if (gate.op === 'mul' && gate.value >= 4)
          state.events.push({ type: 'bigGate', u: unit.u, v: unit.v, value: gate.value, row, lane: gateLane });
        if (gate.op === 'cannon' || gate.op === 'rate' || gate.op === 'speed' || gate.op === 'size' || gate.op === 'bonus') {
          // One-shot panel: the first unit through takes the upgrade, then
          // the panel is spent (greyed) for the rest of the stage. No coins
          // or meta progression: the panel itself is the whole upgrade.
          const bit = 1 << (row * 3 + gateLane);
          if (!(state.usedPanels & bit)) {
            state.usedPanels |= bit;
            if (gate.op === 'cannon')
              state.cannons = Math.min(MOB_MAX_CANNONS, (state.cannons ?? 1) + 1);
            else if (gate.op === 'bonus') {
              for (let i = 0; i < gate.value && blueNext.length < MOB_BLUE_CAP; i++)
                blueNext.push({
                  u: Math.min(laneHi, Math.max(laneLo, unit.u + (nextRand(state) - 0.5) * 2.4)),
                  v: unit.v - nextRand(state) * 1.2, w: (nextRand(state) - 0.5) * 0.35,
                  g: unit.g, t: 0, hp: 1, l: unit.l,
                });
            }
            else if (gate.op === 'rate') state.rateMul = Math.min(1.8, (state.rateMul ?? 1) * 1.25);
            else if (gate.op === 'speed') state.speedMul = Math.min(1.6, (state.speedMul ?? 1) * 1.18);
            else state.sizeMul = Math.min(1.8, (state.sizeMul ?? 1) * 1.25);
            state.events.push({ type: 'cannonUp', u: unit.u, v: unit.v, cannons: state.cannons, row, lane: gateLane, kind: gate.op });
          }
        }
        const copies = gate.op === 'div'
          ? (nextRand(state) < 1 / gate.value ? 1 : 0)
          : gate.op === 'mul' ? applyGate(1, gate) : 1;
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
    if (state.barrierHp > 0 && Math.abs(unit.u - MOB_LANES[config.barrier.lane]) < 1.6 &&
        prevV < config.barrier.v && unit.v >= config.barrier.v) {
      state.barrierHp = Math.max(0, state.barrierHp - ((state.sizeMul ?? 1) >= 1.2 ? 2 : 1));
      if (state.barrierHp === 0) state.events.push({ type: 'barrierBroken', u: unit.u, v: unit.v });
      continue;
    }
    if (unit.v >= MOB_LANE_LENGTH - 0.7) {
      state.bossHp = Math.max(0, state.bossHp - ((state.sizeMul ?? 1) >= 1.2 ? 2 : 1));
      continue;
    }
    blueNext.push(unit);
  }
  state.blue = blueNext.slice(0, MOB_BLUE_CAP);

  // Red crowd pushes north toward the cannon line.
  const redNext = [];
  for (const unit of state.red) {
    unit.v -= RED_SPEED * step;
    unit.l ??= mobLaneForAim(unit.u);
    const [redLo, redHi] = mobLaneBounds(unit.l);
    unit.u = Math.min(redHi, Math.max(redLo, unit.u + unit.w * step));
    if (unit.v <= 0.25) {
      state.baseHp = Math.max(0, state.baseHp - 1);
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
        if (!deadRed.has(foe) && Math.abs(foe.u - unit.u) < 0.34 && Math.abs(foe.v - unit.v) < 0.34) {
          deadRed.add(foe);
          return false;
        }
      }
    }
    return true;
  });
  if (deadRed.size) state.red = state.red.filter(unit => !deadRed.has(unit));

  if (state.events.length > 40) state.events.splice(0, state.events.length - 40);

  if (state.bossHp <= 0) {
    state.phase = 'cleared';
    state.events.push({ type: 'cleared' });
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
  const fresh = createMobState(stage);
  fresh.phase = 'playing';
  return fresh;
}

// ---- World placement -------------------------------------------------------
// Arena south of the west campus: entrance gap in the campus south border at
// local x -21..-15, deck just inside, lane running south to the boss.
const CX = -18;               // lane centre, local x
const CANNON_Z = -71.6;       // v = 0
const DECK = { minX: -22.6, maxX: -13.4, minZ: -71.3, maxZ: -69.1 };
export const MOB_AIM_LIMIT = 4.6; // deck half-width: cannon sits under the avatar
// Aim for a player at local (lx, lz), or null when not standing on the deck.
// Continuous across the whole deck, never snapped to a lane.
export function mobDeckAim(lx, lz) {
  if (!Number.isFinite(lx) || !Number.isFinite(lz)) return null;
  if (lx < DECK.minX || lx > DECK.maxX || lz < DECK.minZ || lz > DECK.maxZ) return null;
  return Math.min(MOB_AIM_LIMIT, Math.max(-MOB_AIM_LIMIT, lx - CX));
}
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
  let guestTimeBase = 0, guestClockBase = 0;

  const laneZ = v => z + CANNON_Z - v;
  const laneX = u => x + CX + u;

  // Arena floor, rails and end wall. The lane itself stays walkable so a
  // visitor can stand in the crowd; the rails keep the arena readable.
  const sand = material(0xd8b98a);
  box(CX, 0.02, CANNON_Z - MOB_LANE_LENGTH / 2 - 0.3, 11.4, 0.04, MOB_LANE_LENGTH + 4.1, sand);
  // Three painted lanes (left blue / centre purple / right orange), with
  // chevrons pointing at the boss so the choice reads from the deck.
  const LANE_COLORS = [0x2f7fe0, 0x9b4de8, 0xf08a24];
  const flames = [];
  MOB_LANES.forEach((u, lane) => {
    box(CX + u, 0.045, CANNON_Z - MOB_LANE_LENGTH / 2, 3.25, 0.03, MOB_LANE_LENGTH + 1.6,
      material(lane === 1 ? 0xe3c298 : 0xeccfa3));
    for (const edge of [-1.58, 1.58])
      box(CX + u + edge, 0.071, CANNON_Z - MOB_LANE_LENGTH / 2, 0.09, 0.02, MOB_LANE_LENGTH + 1.6,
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
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.55, 10).translate(0, 0.275, 0), // 根元を基準に伸び縮みさせる
        new THREE.MeshStandardMaterial({ color: 0xffa726, emissive: 0xff6d00, emissiveIntensity: 1.6 }));
      flame.position.set(laneX(side * 5.95), 2.98, laneZ(v));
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
  cannon.scale.setScalar(0.62); // ad-sized cannon, not a monument
  cannon.position.set(laneX(0), 0.05, z + CANNON_Z + 0.4);
  group.add(cannon);
  // Extra cannons earned from cannon panels, fanned out beside the first.
  const extraCannons = [];
  for (let i = 1; i < MOB_MAX_CANNONS; i++) {
    const clone = cannon.clone();
    clone.visible = false;
    group.add(clone);
    extraCannons.push(clone);
  }
  colliders.push({
    minX: x + CX - 4.6, maxX: x + CX + 4.6,
    minZ: z + CANNON_Z - 0.1, maxZ: z + CANNON_Z + 0.9, topY: 0.55,
  });

  // Enemy cannon at the boss end: red, facing the player, slides to the
  // lane the player is firing down and pours red crowd out of it.
  const enemyCannon = cannon.clone();
  enemyCannon.traverse(mesh => {
    if (mesh.isMesh) mesh.material = new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.5 });
  });
  enemyCannon.rotation.y = Math.PI;
  enemyCannon.position.set(laneX(0), 0.05, laneZ(MOB_LANE_LENGTH - 0.4));
  group.add(enemyCannon);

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
  const crownParts = [];
  const crownBand = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.8, 0.3, 20, 1, true), gold);
  crownBand.position.y = 3.02;
  boss.add(crownBand); crownParts.push(crownBand);
  [0xe84a4a, 0x54a8e8, 0x37b24d, 0x9b4de8, 0xe84a4a].forEach((color, i) => {
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.13),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.8 }));
    const angle = (i - 2) * 0.55;
    gem.position.set(Math.sin(angle) * 0.76, 3.02, Math.cos(angle) * 0.76);
    boss.add(gem); crownParts.push(gem);
  });
  for (let i = -2; i <= 2; i++) {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.55, 8), gold);
    spike.position.set(i * 0.42, 3.38 - Math.abs(i) * 0.12, 0);
    boss.add(spike); crownParts.push(spike);
  }
  const horns = [];
  for (const side of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.95, 10), material(0xe8e0d0));
    horn.position.set(side * 0.95, 3.05, 0);
    horn.rotation.z = -side * 0.55;
    horn.visible = false;
    boss.add(horn);
    horns.push(horn);
  }
  const applyBossVariant = () => {
    const variant = mobStageConfig(state.stage).bossVariant;
    const colors = [[0xf2b83b, 0x6b4400], [0x9b4de8, 0x3a1466], [0x37b24d, 0x14532a]][variant];
    gold.color.setHex(colors[0]);
    gold.emissive.setHex(colors[1]);
    crownParts.forEach(part => { part.visible = variant === 0; });
    horns.forEach(horn => { horn.visible = variant === 1; });
    boss.scale.setScalar(variant === 2 ? 1.18 : 1);
  };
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
    : gate.op === 'cannon' ? text('mob.cannonGate')
    : gate.op === 'rate' ? text('mob.rateGate')
    : gate.op === 'speed' ? text('mob.speedGate')
    : gate.op === 'size' ? text('mob.sizeGate')
    : gate.op === 'bonus' ? text('mob.bonusGate', { value: gate.value })
    : gate.op === 'add' ? '+' + gate.value : '−' + gate.value;
  let gatePanels = [];
  let gateMovers = [];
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
    gateMovers = GATE_ROWS.map(() => []);
    GATE_ROWS.forEach((v, row) => {
      config.gates[row].forEach((gate, lane) => {
        const good = gate.op === 'mul' && gate.value >= 4;
        const bad = gate.op === 'div';
        const color = bad ? 0xe84a4a : gate.op === 'cannon' ? 0x2470c8 : gate.op === 'rate' ? 0xf08a24 : gate.op === 'speed' ? 0x12b5a5 : gate.op === 'size' ? 0xe84a9b : gate.op === 'bonus' ? 0xffb300 : good ? 0x9b4de8 : 0x37b24d;
        const u = MOB_LANES[lane];
        const depth = laneZ(v) + (lane - 1) * 0.16; // 動くゲートどうしが、前後にずれてすれ違う
        const panel = new THREE.Mesh(
          new THREE.PlaneGeometry(3.2, 1.35),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.38, side: THREE.DoubleSide, depthWrite: false })
        );
        panel.position.set(laneX(u), 0.72, depth);
        gateGroup.add(panel);
        gatePanels[row][lane] = panel;
        // Frame: top beam in the lane colour, posts at the lane edges.
        const beam = new THREE.Mesh(new THREE.BoxGeometry(3.35, 0.16, 0.14),
          material([0x2f7fe0, 0x9b4de8, 0xf08a24][lane]));
        beam.position.set(laneX(u), 1.47, depth);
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
        ctx.fillStyle = '#ffffff'; ctx.font = gate.op === 'mul' || gate.op === 'div' ? 'bold 112px sans-serif' : 'bold 64px sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 12;
        ctx.fillText(gateLabel(gate), 192, 100);
        const label = new THREE.Mesh(
          new THREE.PlaneGeometry(2.6, 0.95),
          new THREE.MeshBasicMaterial({ map: staticCanvasTexture(canvas), transparent: true, side: THREE.DoubleSide })
        );
        label.position.set(laneX(u), 0.75, depth + 0.03);
        gateGroup.add(label);
        gateMovers[row][lane] = { panel, label, beam, lane };
        if (gate.op === 'none') { panel.visible = false; label.visible = false; beam.visible = false; }
      });
      for (const edge of [-5.05, -1.7, 1.7, 5.05]) {
        const postMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.65, 10), material(0x39424e));
        postMesh.position.set(laneX(edge), 0.82, laneZ(v));
        gateGroup.add(postMesh);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8),
          new THREE.MeshStandardMaterial({ color: 0xffd54f, emissive: 0xffb300, emissiveIntensity: 0.7 }));
        cap.position.set(laneX(edge), 1.72, laneZ(v));
        gateGroup.add(cap);
      }
    });
  };

  // Barricade wall across the richest lane with an HP plate.
  const barrierWall = new THREE.Group();
  const wallMesh = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.5, 0.35), material(0x8d6e63));
  wallMesh.position.y = 0.75;
  barrierWall.add(wallMesh);
  for (let i = -1; i <= 1; i++) {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.7, 0.1), wood);
    plank.position.set(i * 1.1, 0.85, 0.22);
    plank.rotation.z = i * 0.18;
    barrierWall.add(plank);
  }
  const barrierCanvas = document.createElement('canvas');
  barrierCanvas.width = 384; barrierCanvas.height = 160;
  const bctx2 = barrierCanvas.getContext('2d', { willReadFrequently: true });
  const barrierTexture = new THREE.CanvasTexture(barrierCanvas);
  barrierTexture.colorSpace = THREE.SRGBColorSpace;
  const barrierLabel = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.8),
    new THREE.MeshBasicMaterial({ map: barrierTexture, transparent: true, side: THREE.DoubleSide }));
  barrierLabel.position.set(0, 1.95, 0);
  barrierWall.add(barrierLabel);
  group.add(barrierWall);
  const drawBarrier = () => {
    const config = mobStageConfig(state.stage);
    barrierWall.position.set(laneX(MOB_LANES[config.barrier.lane]), 0, laneZ(config.barrier.v));
    barrierWall.visible = (state.barrierHp ?? 0) > 0;
    if (!barrierWall.visible) return;
    bctx2.clearRect(0, 0, 384, 160);
    bctx2.fillStyle = 'rgba(40,26,18,0.9)'; bctx2.fillRect(52, 18, 280, 124);
    bctx2.strokeStyle = '#ffb74d'; bctx2.lineWidth = 6; bctx2.strokeRect(52, 18, 280, 124);
    bctx2.fillStyle = '#ffffff'; bctx2.font = 'bold 72px sans-serif';
    bctx2.textAlign = 'center'; bctx2.textBaseline = 'middle';
    bctx2.fillText(String(state.barrierHp), 192, 84);
    barrierTexture.needsUpdate = true;
    const frac = Math.max(0.25, state.barrierHp / config.barrier.hp);
    wallMesh.scale.y = frac;
    wallMesh.position.y = 0.75 * frac;
  };

  // Stage board and start pedestal flanking the entrance, facing the campus.
  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = 640; boardCanvas.height = 500;
  const bctx = boardCanvas.getContext('2d', { willReadFrequently: true });
  const boardTexture = new THREE.CanvasTexture(boardCanvas);
  boardTexture.colorSpace = THREE.SRGBColorSpace;
  const drawBoard = () => {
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
    bctx.fillText(text('mob.counts', { blue: viewBlue.length, red: viewRed.length, cannons: state.cannons ?? 1 }), 320, 190);
    bctx.font = 'bold 36px sans-serif';
    bctx.fillStyle = state.phase === 'playing' ? '#a5d6a7' : '#ffd54f';
    const hint = state.phase === 'playing' ? text('mob.hintAim')
      : state.phase === 'cleared' ? text('mob.cleared')
      : state.phase === 'lost' ? text('mob.lost')
      : text('mob.hintStart');
    bctx.fillText(hint, 320, 262, 600);
    const laneName = ['left', 'center', 'right'][mobLaneForAim(cannonU)];
    bctx.font = 'bold 30px sans-serif';
    bctx.fillStyle = ['#83c5ff', '#d0a4ff', '#ffba75'][mobLaneForAim(cannonU)];
    bctx.fillText(text('mob.selectedLane', { lane: text('mob.lane.' + laneName) }), 320, 294, 600);
    bctx.font = '28px sans-serif'; bctx.fillStyle = '#ffe082';
    bctx.fillText(text('mob.upgrades', {
      rate: Math.round(((state.rateMul ?? 1) - 1) * 100),
      speed: Math.round(((state.speedMul ?? 1) - 1) * 100),
      size: Math.round(((state.sizeMul ?? 1) - 1) * 100),
    }), 320, 322, 600);
    bctx.fillStyle = '#cfd8dc';
    bctx.fillText(text('mob.howto'), 320, 356, 600);
    boardTexture.needsUpdate = true;
    applyBossVariant();
    drawHp();
    drawBarrier();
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
    new THREE.SphereGeometry(0.24, 20, 14),
    new THREE.MeshStandardMaterial({ color: 0x37b24d, emissive: 0x37b24d, emissiveIntensity: 0.6, roughness: 0.35 })
  );
  startButton.position.set(x + pedestalX, 0.98, z + pedestalZ);
  group.add(startButton);
  colliders.push({
    minX: x + pedestalX - 0.22, maxX: x + pedestalX + 0.22,
    minZ: z + pedestalZ - 0.22, maxZ: z + pedestalZ + 0.22, topY: 0.95,
  });
  // Big START label over the button so it reads from the arch.
  const startCanvas = document.createElement('canvas');
  startCanvas.width = 512; startCanvas.height = 160;
  const stctx = startCanvas.getContext('2d', { willReadFrequently: true });
  stctx.fillStyle = '#1b7a43'; stctx.fillRect(0, 0, 512, 160);
  stctx.strokeStyle = '#ffffff'; stctx.lineWidth = 8; stctx.strokeRect(8, 8, 496, 144);
  stctx.fillStyle = '#ffffff'; stctx.font = 'bold 84px sans-serif';
  stctx.textAlign = 'center'; stctx.textBaseline = 'middle';
  stctx.fillText(text('mob.start'), 256, 84, 470);
  const startLabel = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 0.47),
    new THREE.MeshBasicMaterial({ map: staticCanvasTexture(startCanvas), side: THREE.DoubleSide }));
  startLabel.position.set(x + pedestalX, 1.55, z + pedestalZ);
  group.add(startLabel);

  // Crowds: proper little characters (head, body, swinging arms and legs),
  // each part one InstancedMesh per side, so a x100 crowd is still only a
  // dozen draw calls. Chunky proportions like the ads, readable from the deck.
  // Solid colour head to toe like the ads: allies all blue, enemies all red.
  const crowdParts = (cap, color) => {
    const make = geo => {
      const mesh = new THREE.InstancedMesh(geo,
        new THREE.MeshLambertMaterial({ color }), cap);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      group.add(mesh);
      return mesh;
    };
    // Low segment counts on purpose: at the 600+400 cap the old geometry
    // was ~1.5M triangles of crowd alone, which is what made phones lag.
    return {
      body: make(new THREE.CapsuleGeometry(0.23, 0.34, 2, 8)),
      head: make(new THREE.SphereGeometry(0.24, 10, 7)),
      armL: make(new THREE.CapsuleGeometry(0.075, 0.3, 2, 6)),
      armR: make(new THREE.CapsuleGeometry(0.075, 0.3, 2, 6)),
      legL: make(new THREE.CapsuleGeometry(0.09, 0.26, 2, 6)),
      legR: make(new THREE.CapsuleGeometry(0.09, 0.26, 2, 6)),
    };
  };
  const blueParts = crowdParts(MOB_BLUE_CAP, 0x2f7fe0);
  const redParts = crowdParts(MOB_RED_CAP, 0xe03a2f);
  const dummy = new THREE.Object3D();
  const renderCrowd = (parts, list, phase, scale = 1) => {
    const count = Math.min(list.length, parts.body.instanceMatrix.count);
    const facing = phase === 0 ? Math.PI : 0; // blue runs south, red north
    const dir = phase === 0 ? -1 : 1;
    for (let i = 0; i < count; i++) {
      const unit = list[i];
      const run = clock * 11 + i * 1.7 + phase;
      const bounce = Math.abs(Math.sin(run)) * (state.phase === 'cleared' ? 0.2 : 0.07);
      const cx = laneX(unit.u), cz = laneZ(unit.v);
      const set = (mesh, dx, dy, dz, rx, rz) => {
        dummy.position.set(cx + dx * scale, (dy + bounce) * scale, cz + dz * scale);
        dummy.rotation.set(rx, facing, rz);
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      };
      // Body leaning into the run, big head on top.
      set(parts.body, 0, 0.62, 0, dir * 0.16, Math.sin(run) * 0.07);
      set(parts.head, 0, 1.12, dir * 0.05, 0, Math.sin(run) * 0.06);
      // Arms and legs swing opposite each other like a run cycle.
      const swing = Math.sin(run) * 0.85;
      set(parts.armL, -0.32, 0.68, dir * Math.sin(run) * 0.14, swing, 0.35);
      set(parts.armR, 0.32, 0.68, -dir * Math.sin(run) * 0.14, -swing, -0.35);
      set(parts.legL, -0.13, 0.24, -dir * Math.sin(run) * 0.16, -swing, 0);
      set(parts.legR, 0.13, 0.24, dir * Math.sin(run) * 0.16, swing, 0);
    }
    for (const mesh of Object.values(parts)) {
      mesh.count = count;
      // Upload only the live instances, not the whole 600/400 pool buffer.
      mesh.instanceMatrix.addUpdateRange(0, count * 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
  };

  // Particle bursts for gates and clears (local rendering of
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
    } else if (event.type === 'cannonUp') {
      burst(event.u, event.v, 0x54a8e8, 26, 1.3);
      tone(440, 0.07, 0.2, 'triangle');
      setTimeout(() => tone(880, 0.07, 0.25, 'triangle'), 90);
    } else if (event.type === 'barrierBroken') {
      burst(event.u, event.v, 0xffb74d, 34, 1.5);
      tone(196, 0.09, 0.4, 'square');
    } else if (event.type === 'baseHit') {
      burst(event.u, 0.3, 0xe84a4a, 8, 0.8);
      tone(140, 0.05, 0.15, 'square');
    } else if (event.type === 'cleared') {
      for (let i = 0; i < 5; i++) burst(-4 + i * 2, MOB_LANE_LENGTH - 2 - i, [0xffd54f, 0x54a8e8, 0x9b4de8][i % 3], 36, 1.7);
      [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.08, 0.35, 'triangle'), i * 110));
    } else if (event.type === 'lost') {
      tone(220, 0.09, 0.6, 'sawtooth');
      setTimeout(() => tone(147, 0.09, 0.8, 'sawtooth'), 180);
    }
  };

  const localAim = () => {
    const p = localPlayer?.group?.position;
    if (!p) return null;
    return mobDeckAim(p.x - x, p.z - z);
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
      cannonU, time: state.time, cannons: state.cannons, usedPanels: state.usedPanels, rateMul: state.rateMul, speedMul: state.speedMul, sizeMul: state.sizeMul, enemyCannonLane: state.enemyCannonLane, barrierHp: state.barrierHp, ev: pendingEvents.splice(0),
      blue: pack(state.blue), red: packRed(state.red),
    });
  };

  const beginStage = stage => {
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

  exhibit('ai-test-mob-start', () => ({
    target: { x: x + pedestalX, z: z + pedestalZ },
    // No auto-approach: pressing the prompt must never drag the avatar off
    // the deck toward the pedestal (that also turned the camera away from
    // the crowd). Reach covers the deck, and while playing there is no
    // prompt at all because starting is automatic.
    approach: false,
    reach: 6.5,
    available: () => state.phase !== 'playing',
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
        guestAim = Math.min(MOB_AIM_LIMIT, Math.max(-MOB_AIM_LIMIT, data.u));
        guestAimAt = clock;
      }
    } else if (id === mp().hostId() && name === 'mob:state' && data) {
      const stageChanged = data.stage !== state.stage;
      state = {
        ...state,
        stage: data.stage, phase: data.phase, bossHp: data.bossHp, baseHp: data.baseHp,
        time: data.time ?? state.time, cannons: data.cannons ?? state.cannons, usedPanels: data.usedPanels ?? 0, rateMul: data.rateMul ?? 1, speedMul: data.speedMul ?? 1, sizeMul: data.sizeMul ?? 1, enemyCannonLane: data.enemyCannonLane ?? 1, barrierHp: data.barrierHp ?? state.barrierHp,
      };
      guestTimeBase = state.time; guestClockBase = clock;
      for (const event of data.ev ?? []) handleEvent(event);
      cannonU = Number.isFinite(data.cannonU) ? data.cannonU : cannonU;
      viewBlue = unpack(data.blue);
      viewRed = unpackRed(data.red);
      if (stageChanged) drawGates();
      drawBoard();
    }
  });

  // Stepping onto the deck starts the game: no button hunt, but also no
  // starting while merely passing the arch or the casino passage (the old
  // radius reached north of the arch into the campus). After a clear/loss
  // the next stage/retry also starts by itself while the player stays on
  // the deck.
  const atArena = () => localAim() !== null;
  let prevPhase = state.phase, phaseChangedAt = 0, autoStartClock = 0;
  let prevBossHp = state.bossHp, bossFlinchAt = -Infinity;
  let accumulator = 0, stateClock = 0, aimClock = 0, boardClock = 0, crowdClock = 1;
  hooks.on('frame', dt => {
    if (!group.visible) return;
    const step = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.05);
    clock += step;
    if (state.phase !== prevPhase) { prevPhase = state.phase; phaseChangedAt = clock; }
    autoStartClock += step;
    if (state.phase !== 'playing' && atArena() && autoStartClock >= 0.5 &&
        (state.phase === 'ready' || clock - phaseChangedAt >= 3.5)) {
      autoStartClock = 0;
      requestStart();
    }

    if (isHost()) {
      const aim = localAim();
      if (aim !== null) cannonU = aim;
      else if (guestAim !== null && clock - guestAimAt < 1.5) cannonU = guestAim;
      if (state.phase === 'playing') {
        // Simulation follows real time even at low frame rates (the 0.05s
        // clamp above is only for animation); otherwise a slow phone sees
        // the crowd trickle in slow motion and allies look absent.
        accumulator += Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.25);
        let guard = 0;
        while (accumulator >= 1 / 30 && guard++ < 8) {
          simulateMobStep(state, 1 / 30, cannonU);
          accumulator -= 1 / 30;
          if (state.phase !== 'playing') { drawBoard(); broadcast(); break; }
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
      // Guest: extrapolate the crowd between the host's 8Hz broadcasts so
      // it flows instead of jumping eight times a second.
      if (state.phase === 'playing') {
        for (const unit of viewBlue) unit.v = Math.min(MOB_LANE_LENGTH, unit.v + BLUE_SPEED * (state.speedMul ?? 1) * step);
        for (const unit of viewRed) unit.v = Math.max(0, unit.v - RED_SPEED * step);
      }
      // Guest: send deck aim to the host a few times a second.
      const aim = localAim();
      aimClock += step;
      if (aim !== null && aimClock >= 0.15) {
        aimClock = 0;
        hooks.emit('multiplayer:send', 'mob:aim', { u: aim });
      }
    }

    // The cannon moves in parallel with the avatar, continuously across
    // the deck (never lane-snapped), and recoils as it fires. Direct
    // placement, no smoothing lag between avatar and cannon.
    cannon.position.x = laneX(cannonU);
    const cannonCount = Math.min(MOB_MAX_CANNONS, Math.max(1, state.cannons ?? 1));
    const allCannons = [cannon, ...extraCannons];
    allCannons.forEach((mesh, i) => {
      mesh.visible = i < cannonCount;
      if (!mesh.visible) return;
      mesh.position.x = Math.min(laneX(4.9), Math.max(laneX(-4.9),
        cannon.position.x + (i - (cannonCount - 1) / 2) * 0.85));
      mesh.position.z = z + CANNON_Z + 0.4 +
        (state.phase === 'playing' ? Math.max(0, Math.sin(clock * 11 + i * 1.3)) * 0.07 : 0);
    });
    muzzle.material.emissiveIntensity = state.phase === 'playing' ? 0.9 + Math.sin(clock * 14) * 0.35 : 0.35;
    const enemyTargetX = laneX(MOB_LANES[state.enemyCannonLane ?? 1]);
    enemyCannon.position.x += (enemyTargetX - enemyCannon.position.x) * Math.min(1, step * 3);
    enemyCannon.position.z = laneZ(MOB_LANE_LENGTH - 0.4) -
      (state.phase === 'playing' ? Math.max(0, Math.sin(clock * 9)) * 0.07 : 0);
    for (const { shoulder, side } of bossArms) {
      const raised = state.phase === 'cleared' ? 2.8 : 0.25 + Math.sin(clock * 2.2 + side) * 0.18;
      shoulder.rotation.z += (side * raised - shoulder.rotation.z) * Math.min(1, step * 7);
    }
    flames.forEach((flame, i) => {
      const flicker = 1 + Math.sin(clock * 11 + i * 2.3) * 0.18;
      flame.scale.set(flicker, 1 + Math.sin(clock * 13 + i) * 0.25, flicker);
    });
    // Panels slide with the simulation clock (guests extrapolate between
    // the host's 8Hz broadcasts so the motion stays smooth and in sync).
    const gateTime = isHost() ? state.time
      : state.phase === 'playing' ? guestTimeBase + (clock - guestClockBase) : state.time;
    gateMovers.forEach((rowMovers, row) => {
      for (const mover of rowMovers) {
        if (!mover) continue;
        const px = laneX(MOB_LANES[mover.lane] + mobGateOffsetAt(row, mover.lane, gateTime));
        mover.panel.position.x = px;
        mover.label.position.x = px;
        mover.beam.position.x = px;
      }
    });
    gatePanels.forEach((rowPanels, row) => rowPanels.forEach((panel, lane) => {
      if (!panel) return;
      const spent = (state.usedPanels ?? 0) & (1 << (row * 3 + lane));
      panel.material.opacity = spent ? 0.08 : 0.38;
      const mover = gateMovers[row]?.[lane];
      if (mover) mover.label.material.opacity = spent ? 0.22 : 1;
    }));
    if (gateFlash && clock - gateFlash.at < 0.45) {
      const panel = gatePanels[gateFlash.row]?.[gateFlash.lane];
      if (panel) panel.material.opacity = 0.38 + 0.5 * (1 - (clock - gateFlash.at) / 0.45);
    }
    startButton.material.emissiveIntensity = state.phase === 'playing' ? 0.15 : 0.75 + Math.sin(clock * 5) * 0.3;
    if (state.bossHp < prevBossHp) bossFlinchAt = clock;
    prevBossHp = state.bossHp;
    const flinch = Math.max(0, 1 - (clock - bossFlinchAt) / 0.18);
    boss.position.y = state.phase === 'cleared' ? Math.abs(Math.sin(clock * 6)) * 0.25 : Math.sin(clock * 2) * 0.05;
    boss.rotation.z = Math.sin(clock * 40) * 0.03 * flinch;
    boss.rotation.y = Math.sin(clock * 0.8) * 0.14;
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
    // Crowd matrices update at simulation rate (30Hz), not every display
    // frame, and not at all when the player is far from the arena (the
    // instanced meshes have frustumCulled off, so they would otherwise
    // draw a full crowd from anywhere in the room).
    crowdClock += step;
    const crowdVisible = nearArena();
    for (const parts of [blueParts, redParts])
      for (const mesh of Object.values(parts)) mesh.visible = crowdVisible;
    if (crowdVisible && crowdClock >= 1 / 30) {
      crowdClock = 0;
      renderCrowd(blueParts, viewBlue, 0, 0.72 * (state.sizeMul ?? 1));
      renderCrowd(redParts, viewRed, 2.1, 0.72);
    }
  }, { active: () => group.visible });

  drawGates();
  drawBoard();
}
