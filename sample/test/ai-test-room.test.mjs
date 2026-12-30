import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import * as THREE from 'three';
import { AI_TEST_ROOM, AI_TEST_BOUNDS, AI_TEST_ORIGIN, installAiTestRoom } from '../rooms/ai-test-room/index.js';
import { ROOMS, roomPoint, buildLayout } from '../rooms/ai-test-room/layout.js';
import { AI_TEST_MAP_BOUNDS, AI_TEST_MAP_PLACES, createAiTestMapProjection, drawAiTestMap } from '../rooms/ai-test-room/map.js';
import {
  isNpcWithinRange, npcFacingYaw,
  npcExpressionsForGesture, npcGesturesForExpression
} from '../rooms/ai-test-room/npc.js';
import { AvatarEntity } from '../../src/player/avatar-entity.js';
import { createCodeLabRuntime, evaluateCodeLabChallenge, getCodeLabErrorLine, getCodeLabCompletions, getCodeLabSignatureHelp, highlightCodeLabSyntax, applyCodeLabEditorKey } from '../rooms/ai-test-room/code-lab.js';
import { createHooks, createPluginHost } from '../../src/plugins.js';
import { createScreen } from '../../test/support/entity-room.mjs';
import { interactionDistance } from '../../src/interaction/interaction-reach.js';
import { CASINO_STAIR_STEPS, CASINO_STAIR_TREAD, CASINO_STAIR_WIDTH, CASINO_STAIR_RISE, CASINO_UPPER_FLOOR_Y, createCasinoCollisionBoxes, createCasinoVerticalSupports, liftCasinoCollider, tryStartCasinoSlotSpin } from '../rooms/ai-test-room/casino-layout.js';
import { FLOCK_GOALS, flockHarvestPoints, flockLevel } from '../rooms/ai-test-room/flock-lantern.js';
import { MOB_BLUE_CAP, MOB_LANES, MOB_MAX_CANNONS, applyGate, createMobState, mobDeckAim, mobGateLaneAt, mobGateOffsetAt, mobLaneForAim, mobStageConfig, mobStartStageNumber, simulateMobStep, startMobStage } from '../rooms/ai-test-room/mob-control.js';
import { AQUARIUM_GOALS, applyAquariumMeal, aquariumLevel, aquariumMealPoints } from '../rooms/ai-test-room/dream-aquarium.js';
import { WEATHER_QUEST, applyWeatherQuest, domeParticleCeiling, domeParticleMaxRadius } from '../rooms/ai-test-room/weather-dome.js';
import { GLOBE_QUEST, applyGlobeQuest, globeFacingRotation } from '../rooms/ai-test-room/globe-browser.js';
import { mosaicPattern, applyMosaicAction, gardenTarget, applyGardenAction,
  theatreActs, theatreTarget, theatrePhase, applyTheatreAction,
  MEMORY_MAX_SEQUENCE, memoryPhase, memoryShownTile, applyMemoryAction } from '../rooms/ai-test-room/workshop-exhibits.js';
import { harmonographTarget, harmonographPhase, applyHarmonographAction,
  pendulumTargetMode, pendulumTolerance, pendulumAngles, pendulumAligned,
  applyPendulumAction } from '../rooms/ai-test-room/science-exhibits.js';

const language = (name) => JSON.parse(readFileSync(new URL(`../lang/${name}.json`, import.meta.url)));
const context2d = () => new Proxy({}, {
  get: (_, key) => (key === 'createRadialGradient' || key === 'createLinearGradient' ? () => ({ addColorStop() {} })
    : key === 'getImageData' || key === 'createImageData' ? () => ({ data: new Uint8ClampedArray(512 * 512 * 4) }) : () => {}),
  set: () => true
});

test('AI test room guide map preserves the real layout and a uniform map scale', () => {
  assert.deepEqual(AI_TEST_MAP_PLACES.slice(0, 12).map(place => place.id), [...'ABCDEFGHIJKL']);
  assert.deepEqual(AI_TEST_MAP_PLACES.slice(12).map(place => place.id),
    ['network-lab', 'casino', 'mob-arena', 'courtyard', 'woodland']);
  const transform = createAiTestMapProjection(648, 768);
  assert.ok(Math.abs((transform.px(1) - transform.px(0)) -
    (transform.py(0) - transform.py(1))) < 1e-9, 'one metre must occupy the same pixels on both axes');
  assert.deepEqual(AI_TEST_MAP_BOUNDS, { minX: -56, maxX: 31, minZ: -98, maxZ: 7 });
  const targets = drawAiTestMap(context2d(), 648, 768, { x: -13, z: -29 });
  assert.deepEqual(targets.map(target => target.id), AI_TEST_MAP_PLACES.map(place => place.id));
  assert.ok(targets.every(target =>
    target.x >= 0 && target.y >= 0 &&
    target.x + target.width <= 648 && target.y + target.height <= 768),
  'map destination buttons must stay inside the board');
  const places = Object.fromEntries(AI_TEST_MAP_PLACES.map(place => [place.id, place]));
  assert.equal(places['network-lab'].x, -41);
  assert.equal(places['casino'].x, -18);
  assert.equal(places['casino'].z, -53, 'casino uses the shifted installation coordinates');
  assert.equal(places['mob-arena'].z, -83.1, 'Mob Arena is south of the campus, not the casino');
  assert.ok(places['mob-arena'].z < places.casino.z);
  for (const place of AI_TEST_MAP_PLACES) {
    const x = AI_TEST_ORIGIN.x + place.destination.x;
    const z = AI_TEST_ORIGIN.z + place.destination.z;
    assert.ok(x > AI_TEST_BOUNDS.minX && x < AI_TEST_BOUNDS.maxX, place.id);
    assert.ok(z > AI_TEST_BOUNDS.minZ && z < AI_TEST_BOUNDS.maxZ, place.id);
  }
});

test('flock lantern harvest pays more for a wider spread and a longer combo', () => {
  assert.ok(flockHarvestPoints(0.9, 0) > flockHarvestPoints(0.4, 0));
  assert.ok(flockHarvestPoints(0.4, 0) > flockHarvestPoints(0.1, 0));
  assert.ok(flockHarvestPoints(0.8, 4) > flockHarvestPoints(0.8, 0));
  // Out-of-range inputs are clamped instead of producing nonsense scores.
  assert.equal(flockHarvestPoints(5, 99), flockHarvestPoints(1, 8));
  assert.equal(flockHarvestPoints(Number.NaN, Number.NaN), flockHarvestPoints(0, 0));
  assert.equal(flockLevel(0), 1);
  assert.equal(flockLevel(FLOCK_GOALS[0]), 2);
  assert.equal(flockLevel(FLOCK_GOALS.at(-2)), 5);
  assert.equal(flockLevel(FLOCK_GOALS.at(-1)), 5);
});

test('aquarium meals pay for matching the craving and punish a whirlpool mismatch', () => {
  assert.ok(aquariumMealPoints({ theme: 1, craving: 1, current: 0 }) >
    aquariumMealPoints({ theme: 0, craving: 1, current: 0 }));
  assert.ok(aquariumMealPoints({ theme: 1, craving: 1, current: 2 }) >
    aquariumMealPoints({ theme: 1, craving: 1, current: 1 }));
  assert.ok(aquariumMealPoints({ theme: 0, craving: 1, current: 2 }) <
    aquariumMealPoints({ theme: 0, craving: 1, current: 0 }));
  assert.equal(aquariumLevel(0), 1);
  assert.equal(aquariumLevel(AQUARIUM_GOALS[0]), 2);
  assert.equal(aquariumLevel(AQUARIUM_GOALS.at(-2)), 5);
  // A meal starts an eating window, changes the craving, and a second meal
  // inside the window is refused without changing anything.
  const state = { growth: 0, meals: 0, clears: 0, craving: 0, lastGain: 0, fedUntil: 0, celebrateUntil: 0 };
  assert.equal(applyAquariumMeal(state, { theme: 0, current: 1 }, 10), true);
  assert.equal(state.growth, 24);
  assert.notEqual(state.craving, 0);
  assert.equal(applyAquariumMeal(state, { theme: state.craving, current: 2 }, 12), false);
  assert.equal(state.meals, 1);
  // Filling level 5 clears the tank and starts a new round.
  state.growth = AQUARIUM_GOALS.at(-1) - 10;
  assert.equal(applyAquariumMeal(state, { theme: state.craving, current: 0 }, 30), true);
  assert.deepEqual([state.growth, state.clears], [0, 1]);
  assert.ok(state.celebrateUntil > 30);
});

test('weather dome quest stamps the four seasons in order and then laps', () => {
  const state = { step: 0, clears: 0, lastStampAt: 0, celebrateUntil: 0 };
  // Out of order, held precipitation, and a calm autumn press nothing.
  assert.equal(applyWeatherQuest(state, { weather: 1, wind: 0, precipitating: true }, 1), false);
  assert.equal(applyWeatherQuest(state, { weather: 0, wind: 0, precipitating: false }, 1), false);
  assert.equal(applyWeatherQuest(state, { weather: 0, wind: 0, precipitating: true }, 2), true);
  // A duplicate report of the same weather does not stamp twice.
  assert.equal(applyWeatherQuest(state, { weather: 0, wind: 0, precipitating: true }, 2), false);
  assert.equal(applyWeatherQuest(state, { weather: 1, wind: 0, precipitating: true }, 3), true);
  assert.equal(applyWeatherQuest(state, { weather: 2, wind: 1, precipitating: true }, 4), false);
  assert.equal(applyWeatherQuest(state, { weather: 2, wind: 2, precipitating: true }, 4), true);
  assert.equal(state.step, WEATHER_QUEST.length - 1);
  assert.equal(applyWeatherQuest(state, { weather: 3, wind: 2, precipitating: true }, 5), true);
  assert.deepEqual([state.step, state.clears], [0, 1]);
  assert.ok(state.celebrateUntil > 5);
});

test('globe world tour stamps each held target city and then laps', () => {
  const state = { step: 0, clears: 0, lastStampAt: 0, celebrateUntil: 0 };
  // Spinning past Tokyo, or holding the wrong season, presses nothing.
  assert.equal(applyGlobeQuest(state, { city: 0, season: 0, spinning: true }, 1), false);
  assert.equal(applyGlobeQuest(state, { city: 0, season: 1, spinning: false }, 1), false);
  assert.equal(applyGlobeQuest(state, { city: 0, season: 0, spinning: false }, 2), true);
  // A duplicate report of the same held globe does not stamp twice.
  assert.equal(applyGlobeQuest(state, { city: 0, season: 0, spinning: false }, 2), false);
  assert.equal(applyGlobeQuest(state, { city: 1, season: 1, spinning: false }, 3), true);
  assert.equal(applyGlobeQuest(state, { city: 2, season: 2, spinning: false }, 4), true);
  assert.equal(state.step, GLOBE_QUEST.length - 1);
  // Sydney stamps at the winter solstice: southern summer.
  assert.equal(applyGlobeQuest(state, { city: 3, season: 2, spinning: false }, 5), true);
  assert.deepEqual([state.step, state.clears], [0, 1]);
  assert.ok(state.celebrateUntil > 5);
});

test('mosaic pattern quest clears, laps and gets more colours', () => {
  const state = { tiles: Array(9).fill(0), cursor: 0, round: 0, clears: 0, celebrateUntil: 0 };
  const pattern = mosaicPattern(0);
  assert.ok(pattern.filter(value => value !== 0).length >= 3);
  assert.ok(Math.max(...pattern) < 2);
  assert.ok(Math.max(...mosaicPattern(4)) >= 2);
  // One tile short of the pattern; painting it around to the target
  // colour clears the round exactly once.
  state.tiles = pattern.slice();
  state.tiles[8] = (pattern[8] + 3) % 4;
  state.cursor = 8;
  assert.equal(applyMosaicAction(state, 'paint', 2), true);
  assert.deepEqual([state.round, state.clears], [1, 1]);
  assert.deepEqual(state.tiles, Array(9).fill(0));
  assert.ok(state.celebrateUntil > 2);
  // Rotate and mirror keep the composition and move the cursor along.
  state.tiles[0] = 1;
  applyMosaicAction(state, 'rotate', 3);
  assert.equal(state.tiles[2], 1);
  applyMosaicAction(state, 'mirror', 3);
  assert.equal(state.tiles[0], 1);
});

test('mob arena gates multiply the crowd and stages escalate', () => {
  assert.equal(applyGate(10, { op: 'mul', value: 3 }), 30);
  assert.equal(applyGate(10, { op: 'div', value: 2 }), 5);
  assert.equal(applyGate(3, { op: 'sub', value: 10 }), 0);
  assert.equal(applyGate(100, { op: 'mul', value: 100 }), MOB_BLUE_CAP);
  assert.equal(applyGate(Number.NaN, { op: 'mul', value: 3 }), 0);
  const first = mobStageConfig(1), later = mobStageConfig(5);
  assert.ok(later.bossHp > first.bossHp);
  assert.ok(later.enemyRate > first.enemyRate);
  assert.ok(Math.max(...later.gates[3].filter(g => g.op === 'mul').map(g => g.value)) > Math.max(...first.gates[3].filter(g => g.op === 'mul').map(g => g.value)));
  assert.equal(Math.max(...mobStageConfig(99).gates[3].filter(g => g.op === 'mul').map(g => g.value)), 12, 'big multiplier creeps up and caps low');
  // Three lanes, three gate choices per row, columns rotate between stages.
  for (const stage of [1, 2, 3, 4]) {
    const config = mobStageConfig(stage);
    assert.equal(config.gates.length, 4);
    for (const row of config.gates) assert.equal(row.length, 3);
    assert.ok(Math.abs(config.laneWeights.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  }
  assert.deepEqual([mobLaneForAim(-4), mobLaneForAim(-1), mobLaneForAim(0), mobLaneForAim(1), mobLaneForAim(4)],
    [0, 1, 1, 1, 2]);
  const richLane = stage => mobStageConfig(stage).laneWeights.indexOf(Math.max(...mobStageConfig(stage).laneWeights));
  assert.deepEqual([1, 2, 3, 4].map(richLane), [0, 2, 1, 0], 'rich column rotates lanes');
});

test('mob arena gates slide side to side and timing picks the panel', () => {
  // Front rows swing a whole lane each way, deeper rows less; the offset is
  // a pure function of time so host, guests and tests see the same panels.
  for (let row = 0; row < 4; row++) {
    let max = 0;
    for (let t = 0; t < 30; t += 0.05) max = Math.max(max, Math.abs(mobGateOffsetAt(row, 0, t)));
    assert.ok(max > 0.8, 'row ' + row + ' moves');
    assert.equal(mobGateOffsetAt(row, 1, 3.25), mobGateOffsetAt(row, 1, 3.25));
  }
  // The same lane meets different panels at different times.
  const seen = new Set();
  for (let t = 0; t < 15; t += 0.1) seen.add(mobGateLaneAt(0, MOB_LANES[0], t));
  assert.ok(seen.size >= 2, 'panel over the left lane changes over time');
});

test('mob arena simulation is deterministic and the best gates clear stage 1', () => {
  const run = aim => {
    const state = startMobStage(createMobState(1));
    let t = 0;
    while (state.phase === 'playing' && t < 120) { simulateMobStep(state, 1 / 30, aim); t += 1 / 30; }
    return { state, t };
  };
  // Aiming through the big-multiplier side clears; the same inputs replay
  // to the identical outcome, crowd included.
  const a = run(MOB_LANES[0]), b = run(MOB_LANES[0]);
  assert.equal(a.state.phase, 'cleared');
  assert.equal(a.state.bossHp, 0);
  assert.deepEqual(
    a.state.blue.map(u => [u.u, u.v]),
    b.state.blue.map(u => [u.u, u.v]));
  // Parking on one lane stops working in later stages; units never leave
  // the lane they spawned in.
  const late = startMobStage(createMobState(8));
  let lt = 0;
  while (late.phase === 'playing' && lt < 120) { simulateMobStep(late, 1 / 30, MOB_LANES[0]); lt += 1 / 30; }
  assert.equal(late.phase, 'lost');
  assert.ok(a.state.blue.every(u => Math.abs(u.u) <= 4.9), 'crowd stays on the track');
  // A division gate thins the crowd instead of wiping it out.
  const state = startMobStage(createMobState(1));
  for (let i = 0; i < 30 * 6; i++) simulateMobStep(state, 1 / 30, MOB_LANES[0]);
  assert.ok(state.blue.some(u => u.v > 12.5), 'crowd survives past the division gate');
});

test('mob arena cannon panels add parallel cannons once', () => {
  // Cannon panels are a rare reward: absent on stage 1, present on stage 2.
  assert.equal(mobStageConfig(1).gates.flat().filter(g => g.op === 'cannon').length, 0);
  const config = mobStageConfig(2);
  assert.ok(config.gates.flat().some(g => g.op === 'cannon'));
  // Crossing a cannon panel adds a cannon; the spent panel does not repeat.
  const state = startMobStage(createMobState(2));
  assert.equal(state.cannons, 1);
  let guard = 0;
  while (state.cannons < 2 && guard++ < 30 * 25) simulateMobStep(state, 1 / 30, MOB_LANES[0]);
  assert.ok(state.cannons >= 2, 'cannon panel fired');
  assert.ok(state.cannons <= MOB_MAX_CANNONS);
  // More cannons really emit more crowd per second.
  const count = cannons => {
    const st = startMobStage(createMobState(1));
    st.cannons = cannons; st.red = [];
    for (let i = 0; i < 30; i++) { simulateMobStep(st, 1 / 30, MOB_LANES[1]); st.red = []; }
    return st.blue.length;
  };
  assert.ok(count(3) > count(1) * 1.8, 'three cannons out-fire one');
});

test('mob arena upgrade panels work without coins', () => {
  const ops = mobStageConfig(1).gates.flat().map(g => g.op);
  for (const op of ['rate', 'speed', 'size']) assert.ok(ops.includes(op), op);
  const state = startMobStage(createMobState(1));
  assert.equal('coins' in state, false);
  let guard = 0;
  while (state.phase === 'playing' && guard++ < 30 * 30)
    simulateMobStep(state, 1 / 30, MOB_LANES[guard % 90 < 45 ? 1 : 2]);
  assert.ok(state.rateMul > 1 || state.speedMul > 1 || state.sizeMul > 1,
    'an upgrade panel was taken during the run');
  assert.ok(state.rateMul <= 1.8 && state.speedMul <= 1.6 && state.sizeMul <= 1.8, 'caps hold');
});

test('mob arena enemy cannon tracks the player lane', () => {
  const state = startMobStage(createMobState(1));
  for (let i = 0; i < 30 * 5; i++) simulateMobStep(state, 1 / 30, MOB_LANES[2]);
  assert.equal(state.enemyCannonLane, 2, 'enemy cannon swung to the right lane');
  for (let i = 0; i < 30 * 5; i++) simulateMobStep(state, 1 / 30, MOB_LANES[0]);
  assert.equal(state.enemyCannonLane, 0, 'and back to the left');
});

test('mob arena barricade blocks the rich lane until chewed through', () => {
  const config = mobStageConfig(1);
  assert.ok(config.barrier.hp > 0);
  const state = startMobStage(createMobState(1));
  state.blue = [{ u: MOB_LANES[config.barrier.lane], v: config.barrier.v - 0.05, w: 0, g: 15, t: 0, hp: 1, l: config.barrier.lane }];
  const before = state.barrierHp;
  simulateMobStep(state, 1 / 30, 4.2);
  assert.equal(state.barrierHp, before - 1, 'one body, one damage');
  assert.equal(state.blue.length, 0, 'the unit is spent on the wall');
  state.barrierHp = 0;
  state.blue = [{ u: MOB_LANES[config.barrier.lane], v: config.barrier.v - 0.05, w: 0, g: 15, t: 0, hp: 1, l: config.barrier.lane }];
  simulateMobStep(state, 1 / 30, 4.2);
  assert.ok(state.blue.some(u => u.v > config.barrier.v), 'broken wall lets the crowd through');
});

test('mob arena bonus panel dumps in a ready-made crowd', () => {
  assert.ok(mobStageConfig(3).gates.flat().some(g => g.op === 'bonus'));
  assert.ok(!mobStageConfig(1).gates.flat().some(g => g.op === 'bonus'));
  const state = startMobStage(createMobState(3));
  const bonus = mobStageConfig(3).gates.flat().find(g => g.op === 'bonus');
  let guard = 0;
  while (!state.events.some(e => e.kind === 'bonus') && state.phase === 'playing' && guard++ < 30 * 25) {
    simulateMobStep(state, 1 / 30, MOB_LANES[guard % 120 < 60 ? 0 : 1]);
    if (state.events.some(e => e.kind === 'bonus')) break;
    state.events.length = 0;
  }
  assert.ok(bonus.value >= 20 && bonus.value <= 40, 'bonus crowd stays modest');
});

test('mob arena boss variants cycle with different traits', () => {
  assert.deepEqual([1, 2, 3, 4].map(s => mobStageConfig(s).bossVariant), [0, 1, 2, 0]);
  // Purple floods enemies, green brute is tougher with a thicker wall.
  assert.ok(mobStageConfig(2).enemyRate / mobStageConfig(1).enemyRate > 1.2);
  assert.ok(mobStageConfig(3).bossHp > mobStageConfig(2).bossHp);
  assert.ok(mobStageConfig(3).barrier.hp > mobStageConfig(2).barrier.hp);
});

test('mob arena auto-start area is the deck only, aim is continuous', () => {
  // North of the arch (campus side), in the lane, and beside the deck do
  // not count: the game must not start before the player is on the deck.
  assert.equal(mobDeckAim(-18, -67), null, 'campus side of the arch');
  assert.equal(mobDeckAim(-18, -80), null, 'down in the lane');
  assert.equal(mobDeckAim(-24, -70), null, 'west of the deck');
  assert.equal(mobDeckAim(-12, -70), null, 'east of the deck');
  // On the deck the aim follows the avatar continuously, edge to edge.
  assert.equal(mobDeckAim(-18, -70), 0);
  assert.ok(Math.abs(mobDeckAim(-19.3, -70) + 1.3) < 1e-9);
  assert.equal(mobDeckAim(-22.6, -70), -4.6, 'deck west edge');
  assert.equal(mobDeckAim(-13.4, -70), 4.6, 'deck east edge');
  // Slow start: stage 1 trickles, growth comes from the gates.
  assert.ok(mobStageConfig(1).blueRate < 3.5, 'initial fire rate is low');
  assert.ok(mobStageConfig(1).enemyRate < 6, 'enemy flood starts gentle too');
});

test('mob arena steering is continuous, not lane-snapped', () => {
  const state = startMobStage(createMobState(1));
  for (let i = 0; i < 30; i++) simulateMobStep(state, 1 / 30, -1.2);
  const fresh = state.blue.filter(u => u.v < 1.5);
  assert.ok(fresh.length > 0);
  assert.ok(fresh.every(u => Math.abs(u.u + 1.2) < 0.6),
    'units spawn where the cannon points, between lanes included');
});

test('mob arena layout: spaced gates, mostly x2, big only late', () => {
  const config = mobStageConfig(1);
  const muls = config.gates.flat().filter(g => g.op === 'mul');
  assert.ok(muls.filter(g => g.value === 2).length >= 3, 'mostly x2');
  assert.ok(config.gates.slice(0, 3).flat().every(g => g.op !== 'mul' || g.value <= 2),
    'no big multiplier before the last row');
  assert.ok(config.gates[3].some(g => g.op === 'mul' && g.value >= 4), 'big one in the last row');
  assert.ok(config.gates.flat().some(g => g.op === 'none'), 'empty stretches exist');
});

test('mob arena is only the ad game: crowd, gates, red crowd, boss', () => {
  // No coins, upgrades or meta state on the game state at all.
  const state = startMobStage(createMobState(1));
  for (const key of ['coins', 'upgrades', 'combo', 'clears', 'attack'])
    assert.equal(key in state, false, key);
  // Firing starts the moment the stage starts: blue out of the cannon and
  // red out of the boss end within the first second.
  for (let i = 0; i < 30; i++) simulateMobStep(state, 1 / 30, MOB_LANES[0]);
  assert.ok(state.blue.length > 0, 'cannon fires immediately');
  assert.ok(state.red.length > 0, 'red crowd pushes back');
  // Contact trades exactly one for one.
  const duel = startMobStage(createMobState(1));
  duel.red = [{ u: 0, v: 10, w: 0, g: 0, t: 0, hp: 1, l: 1 }];
  duel.blue = [{ u: 0, v: 9.9, w: 0, g: 15, t: 0, hp: 1, l: 1 }];
  simulateMobStep(duel, 1 / 30, 4.2);
  assert.equal(duel.red.length, 0);
  assert.ok(!duel.blue.some(u => Math.abs(u.v - 10) < 0.5));
  assert.equal(mobStartStageNumber(createMobState(2)), 2);
  assert.equal(mobStartStageNumber(state), null, 'no restart while playing');
  assert.equal(mobStartStageNumber({ stage: 2, phase: 'cleared' }), 3);
  assert.equal(mobStartStageNumber({ stage: 2, phase: 'lost' }), 2);
  // Later stages are simply harder: more boss HP, more enemies.
  assert.ok(mobStageConfig(3).bossHp > mobStageConfig(2).bossHp);
  assert.ok(mobStageConfig(4).enemyRate > mobStageConfig(1).enemyRate, 'same variant, later stage floods more');
});

test('harmonograph quest clears when ratio and held phase match the target', () => {
  // Early targets use quarter phases; later rounds ask for finer ones,
  // and a target never repeats the previous round.
  assert.equal(harmonographTarget(0).phaseStep % 4, 0);
  assert.equal(harmonographTarget(3).phaseStep % 2, 0);
  for (let round = 1; round < 12; round++)
    assert.notDeepEqual(harmonographTarget(round), harmonographTarget(round - 1));
  const target = harmonographTarget(0);
  const state = { ratio: target.ratio, phaseStep: (target.phaseStep + 15) % 16,
    held: true, anchorAt: 0, round: 0, clears: 0, celebrateUntil: 0 };
  // Stepping the held phase onto the target clears exactly once.
  assert.equal(applyHarmonographAction(state, 'stepPhase', 2), true);
  assert.deepEqual([state.round, state.clears], [1, 1]);
  assert.ok(state.celebrateUntil > 2);
  // Ratio only cycles while moving; phase only steps while held.
  assert.equal(applyHarmonographAction(state, 'ratio', 3), false);
  applyHarmonographAction(state, 'hold', 3);
  const before = state.phaseStep;
  assert.equal(applyHarmonographAction(state, 'stepPhase', 3), false);
  assert.equal(state.phaseStep, before);
  // Holding snaps the moving phase to the nearest sixteenth, and the
  // moving phase itself comes from the shared anchor, not local frames.
  state.phaseStep = 0; state.anchorAt = 10;
  assert.ok(Math.abs(harmonographPhase(state, 11) - 0.35) < 1e-9);
  applyHarmonographAction(state, 'hold', 11);
  assert.equal(state.phaseStep, 1);
  assert.equal(harmonographPhase(state, 99), Math.PI / 8);
});

test('pendulum quest clears on a lined-up press in the target pattern', () => {
  const state = { mode: 0, releasedMode: 0, releasedAt: -1,
    round: 0, clears: 0, misses: 0, lastMissAt: -1, celebrateUntil: 0 };
  // Pressing before any release is a miss, not a clear.
  assert.equal(applyPendulumAction(state, 'press', 0), false);
  assert.equal(state.misses, 1);
  // Round 1 asks for together; about a second after release the
  // three bobs line up on the same side.
  assert.equal(pendulumTargetMode(0), 0);
  applyPendulumAction(state, 'release', 10);
  // Pressing at the release instant cannot clear: the bobs start
  // lined up, so judgement waits for the swing itself.
  assert.equal(pendulumAligned(state, 10), false);
  assert.equal(applyPendulumAction(state, 'press', 10.2), false);
  assert.equal(pendulumAligned(state, 11), true);
  // Angles come from the shared anchor, so any screen deriving
  // them at the same time sees the same swing.
  assert.deepEqual(pendulumAngles(state, 12.5), pendulumAngles({ ...state }, 12.5));
  assert.equal(applyPendulumAction(state, 'press', 11), true);
  assert.deepEqual([state.round, state.clears], [1, 1]);
  assert.ok(state.celebrateUntil > 11);
  // Round 2 asks for cascade: releasing together again cannot
  // clear even at a lined-up moment, switching pattern releases
  // in cascade and can.
  assert.equal(pendulumTargetMode(1), 1);
  applyPendulumAction(state, 'release', 20);
  assert.equal(applyPendulumAction(state, 'press', 21), false);
  applyPendulumAction(state, 'mode', 30);
  assert.deepEqual([state.mode, state.releasedMode, state.releasedAt], [1, 1, 30]);
  assert.equal(applyPendulumAction(state, 'press', 31.6), true);
  // Later rounds accept a narrower spread, down to a floor.
  assert.ok(pendulumTolerance(4) < pendulumTolerance(0));
  assert.equal(pendulumTolerance(99), 0.07);
});

test('stone garden quest clears, laps and asks for more ripples', () => {
  const state = { direction: 0, ripples: [0, 0, 0], round: 0, clears: 0, celebrateUntil: 0 };
  const target = gardenTarget(0);
  // The target is never the fresh sand a round starts from, and later
  // rounds ask for more ripples in total, capped at three per stone.
  assert.equal(target.ripples.reduce((sum, count) => sum + count, 0), 2);
  assert.equal(gardenTarget(3).ripples.reduce((sum, count) => sum + count, 0), 5);
  assert.equal(gardenTarget(20).ripples.reduce((sum, count) => sum + count, 0), 9);
  assert.ok(gardenTarget(20).ripples.every(count => count <= 3));
  // One ripple short of the target; cycling that stone to the target
  // count (with the direction already right) clears exactly once.
  state.direction = target.direction;
  state.ripples = target.ripples.slice();
  const stone = target.ripples.findIndex(count => count > 0);
  state.ripples[stone] = (target.ripples[stone] + 3) % 4;
  assert.equal(applyGardenAction(state, stone, 2), true);
  assert.deepEqual([state.round, state.clears], [1, 1]);
  assert.deepEqual([state.direction, state.ripples], [0, [0, 0, 0]]);
  assert.ok(state.celebrateUntil > 2);
  // Raking cycles the direction and an unknown action changes nothing.
  applyGardenAction(state, 'rake', 3);
  assert.equal(state.direction, 1);
  assert.equal(applyGardenAction(state, 'bogus', 3), false);
  assert.equal(state.direction, 1);
});

test('theatre show quest clears, laps and asks for more acts', () => {
  const fresh = () => ({ scene: 0, tempo: 0, lighting: 0, act: 0, round: 0,
    clears: 0, phaseBase: 0, phaseAt: 0, celebrateUntil: 0 });
  const state = fresh();
  // The target is never the reset stage an act starts from, and later
  // shows ask for more acts in a row, capped at three.
  assert.notDeepEqual(theatreTarget(0), { scene: 0, tempo: 0, lighting: 0 });
  assert.deepEqual([0, 2, 4, 9].map(theatreActs), [1, 2, 3, 3]);
  for (let round = 0; round < 8; round++) {
    for (let act = 1; act < theatreActs(round); act++) {
      assert.notDeepEqual(theatreTarget(round, act), theatreTarget(round, act - 1));
    }
  }
  // One lighting step short of the target; cycling it into place
  // clears the one-act first show exactly once and resets the stage.
  const target = theatreTarget(0);
  Object.assign(state, target, { lighting: (target.lighting + 2) % 3 });
  assert.equal(applyTheatreAction(state, 'lighting', 2), true);
  assert.deepEqual([state.round, state.clears, state.act], [1, 1, 0]);
  assert.deepEqual([state.scene, state.tempo, state.lighting], [0, 0, 0]);
  assert.ok(state.celebrateUntil > 2);
  // A two-act show advances to the next act instead of clearing, and
  // the next target differs from the production just staged.
  const twoAct = Object.assign(fresh(), { round: 2 });
  const first = theatreTarget(2, 0);
  Object.assign(twoAct, first, { tempo: (first.tempo + 3) % 4 });
  assert.equal(applyTheatreAction(twoAct, 'tempo', 3), false);
  assert.deepEqual([twoAct.act, twoAct.clears], [1, 0]);
  // Tempo changes keep the choreography phase continuous, a paused
  // tempo holds the pose, and an unknown action changes nothing.
  const dancing = Object.assign(fresh(), { tempo: 0, phaseBase: 0, phaseAt: 0 });
  applyTheatreAction(dancing, 'tempo', 5);
  assert.equal(theatrePhase(dancing, 5), 5);
  assert.equal(theatrePhase(dancing, 9), 5);
  assert.equal(applyTheatreAction(dancing, 'bogus', 9), false);
  assert.equal(dancing.tempo, 1);
});

test('memory game is shared, grows, and clears at the full length', () => {
  const fresh = () => ({ sequence: [], entered: 0, phase: 'idle', best: 0,
    clears: 0, showAt: 0, lastPressed: -1, pressedAt: -10, celebrateUntil: 0 });
  const state = fresh();
  // A fixed draw makes the sequence [0, 1, 2, 0, ...] for the test.
  let draw = 0;
  const rng = () => (draw++ % 3) / 3;
  // Starting flashes length 3; presses during the flash are ignored,
  // and the lit tile comes from the shared showAt anchor alone.
  applyMemoryAction(state, 0, 10, rng);
  assert.deepEqual(state.sequence, [0, 1, 2]);
  assert.equal(memoryPhase(state, 10), 'show');
  assert.equal(memoryShownTile(state, 10.1), 0);
  assert.equal(memoryShownTile(state, 10.9), 1);
  applyMemoryAction(state, 0, 10.5, rng);
  assert.equal(state.entered, 0);
  // After the flash the phase is answering without any action, a
  // wrong tile loses, and the next press restarts at length 3.
  assert.equal(memoryPhase(state, 13), 'input');
  applyMemoryAction(state, 1, 13, rng);
  assert.equal(state.phase, 'lost');
  applyMemoryAction(state, 0, 14, rng);
  assert.deepEqual(state.sequence, [0, 1, 2]);
  // Answering correctly wins, records the best, and the next press
  // grows the same sequence by one instead of drawing a new one.
  for (const tile of [0, 1, 2]) applyMemoryAction(state, tile, 17, rng);
  assert.deepEqual([state.phase, state.best], ['won', 3]);
  applyMemoryAction(state, 0, 18, rng);
  assert.deepEqual(state.sequence, [0, 1, 2, 0]);
  // Replay flashes the current sequence again from the top.
  applyMemoryAction(state, 'replay', 30, rng);
  assert.deepEqual([state.phase, state.entered, state.showAt], ['show', 0, 30]);
  // Completing the full length clears exactly once and celebrates;
  // the next press starts over, keeping best and clears.
  const full = Object.assign(fresh(), {
    sequence: Array(MEMORY_MAX_SEQUENCE).fill(1), phase: 'input', entered: 11, best: 11
  });
  assert.equal(applyMemoryAction(full, 1, 40, rng), true);
  assert.deepEqual([full.phase, full.best, full.clears], ['won', 12, 1]);
  assert.ok(full.celebrateUntil > 40);
  applyMemoryAction(full, 0, 50, rng);
  assert.equal(full.sequence.length, 3);
  assert.deepEqual([full.best, full.clears], [12, 1]);
  // Unknown actions change nothing.
  assert.equal(applyMemoryAction(full, 'bogus', 51, rng), false);
  assert.equal(applyMemoryAction(full, 3, 51, rng), false);
});

test('globe facing rotation turns each city toward the room', () => {
  for (const longitude of [139.69, -0.12, -74.01, 151.21]) {
    const rotation = globeFacingRotation(longitude);
    const theta = longitude * Math.PI / 180;
    // Marker local direction (sin lon, cos lon) rotated around y lands on +x.
    const x = Math.sin(theta) * Math.cos(rotation) + Math.cos(theta) * Math.sin(rotation);
    const z = -Math.sin(theta) * Math.sin(rotation) + Math.cos(theta) * Math.cos(rotation);
    assert.ok(Math.abs(x - 1) < 1e-9 && Math.abs(z) < 1e-9, `longitude ${longitude}`);
  }
});

test('weather particles spawn and drift inside the glass dome', () => {
  // At the rim the ceiling is far below the old flat spawn height (1.02),
  // which put most particles outside the glass.
  assert.ok(domeParticleCeiling(0.92) < 0.45);
  assert.ok(domeParticleCeiling(0) > 0.95);
  for (const radius of [0, 0.3, 0.6, 0.92]) {
    const ceiling = domeParticleCeiling(radius);
    assert.ok(domeParticleMaxRadius(ceiling) >= radius - 1e-9);
    // Every spawn point is inside the particle sphere.
    assert.ok(radius ** 2 + (ceiling + 0.02) ** 2 <= 1.02 ** 2 + 1e-9);
  }
});

test('AI room NPC visibility is limited by distance and floor height', () => {
  const npc = { x: 24, y: 0, z: -24 };
  assert.equal(isNpcWithinRange({ x: 32, y: 0, z: -24 }, npc), true);
  assert.equal(isNpcWithinRange({ x: 33.1, y: 0, z: -24 }, npc), false);
  assert.equal(isNpcWithinRange({ x: 24, y: 3.1, z: -24 }, npc), false);
  assert.equal(isNpcWithinRange(null, npc), false);
});

test('AI room NPC turns toward the visitor without moving its position', () => {
  assert.equal(npcFacingYaw({ x: 0, z: 0 }, { x: 1, z: 0 }), Math.PI / 2);
  assert.equal(npcFacingYaw({ x: 0, z: 0 }, { x: 0, z: 1 }), 0);
  assert.equal(npcFacingYaw({ x: 0, z: 0 }, { x: 0, z: 0 }), null);
});

test('AI room NPC keeps facial expression and social gesture meanings aligned', () => {
  const expressions = new Set([
    'happy', 'joy', 'fun', 'relaxed', 'surprised', 'sad', 'angry', 'jito'
  ]);
  const emotes = new Set(['wave', 'cheer', 'clap']);

  assert.deepEqual(npcExpressionsForGesture('wave', expressions), ['happy', 'joy', 'fun', 'relaxed']);
  assert.deepEqual(npcExpressionsForGesture('cheer', expressions), ['happy', 'joy', 'fun']);
  assert.deepEqual(npcExpressionsForGesture('clap', expressions), ['happy', 'joy', 'fun', 'relaxed']);
  assert.deepEqual(npcGesturesForExpression('happy', emotes), ['wave', 'cheer', 'clap']);
  assert.deepEqual(npcGesturesForExpression('joy', emotes), ['cheer', 'clap', 'wave']);
  assert.deepEqual(npcGesturesForExpression('relaxed', emotes), ['wave']);
  for (const mood of ['surprised', 'sad', 'angry', 'jito', null])
    assert.deepEqual(npcGesturesForExpression(mood, emotes), []);
});

test('AI room NPC uses a pushable soft collider', () => {
  const npc = new AvatarEntity({
    position: [0, 0, 0],
    collider: { mode: 'soft', radius: 0.3, height: 1.7, softness: 0.5 }
  });
  const collider = npc.bodyCollider();
  assert.equal(collider.mode, 'soft');
  collider.push(0.5, -0.25);
  assert.equal(npc.position.x, 0.5);
  assert.equal(npc.position.z, -0.25);
  npc.dispose();
});

test('AI test room extends the existing two columns with rooms I-L', () => {
  assert.deepEqual(Object.keys(ROOMS), [...'ABCDEFGHIJKL']);
  assert.deepEqual(roomPoint('I'), { x: 24, z: 0 });
  assert.deepEqual(roomPoint('J'), { x: 24, z: -12 });
  assert.deepEqual(roomPoint('K'), { x: 24, z: -24 });
  assert.deepEqual(roomPoint('L'), { x: 24, z: -36 });
  assert.equal(ROOMS.A.x, 0);
  assert.equal(ROOMS.E.x, 12);
  assert.equal(ROOMS.H.z, -36);
  assert.equal(AI_TEST_BOUNDS.maxX, AI_TEST_ORIGIN.x + 30);
});




test('Code Lab editor auto-pairs brackets and quotes, skips closing pairs and indents blocks', () => {
  const createArea = (value, start = value.length, end = start) => ({
    value, selectionStart: start, selectionEnd: end,
    setRangeText(text, from, to) {
      this.value = this.value.slice(0, from) + text + this.value.slice(to);
      this.selectionStart = this.selectionEnd = from + text.length;
    },
    setSelectionRange(from, to) { this.selectionStart = from; this.selectionEnd = to; }
  });
  const press = (area, key, extra = {}) => {
    const event = { key, shiftKey: false, preventDefault() { this.prevented = true; }, ...extra };
    applyCodeLabEditorKey(area, event);
    return event;
  };
  const paren = createArea('call');
  press(paren, '(');
  assert.equal(paren.value, 'call()');
  assert.equal(paren.selectionStart, 5);
  const quote = createArea('const name = ');
  press(quote, "'");
  assert.equal(quote.value, "const name = ''");
  assert.equal(quote.selectionStart, 14);
  const block = createArea('if (true) {}', 11);
  press(block, 'Enter');
  assert.equal(block.value, 'if (true) {\n  \n}');
  assert.equal(block.selectionStart, 14);
  const nested = createArea('  work();', 9);
  press(nested, 'Enter');
  assert.equal(nested.value, '  work();\n  ');
});

test('Code Lab completion suggests available APIs and filters by typed prefix', () => {
  assert.deepEqual(getCodeLabCompletions('objects.', 8).map(item => item.label), ['box', 'sphere', 'cylinder', 'cone', 'torus', 'add', 'list', 'clear']);
  assert.deepEqual(getCodeLabCompletions('avatar.w', 8).map(item => item.label), ['walk']);
  assert.ok(getCodeLabCompletions('con', 3).some(item => item.label === 'const'));
});

test('Code Lab maps generated stack traces to editor source lines', () => {
  assert.equal(getCodeLabErrorLine({ stack: 'Error: boom\n    at eval (metaroom-code-lab-user.js:5:9)' }), 2);
  assert.equal(getCodeLabErrorLine({ stack: 'Error: boom\n    at eval (<anonymous>:7:2)' }), 4);
  assert.equal(getCodeLabErrorLine(new Error('no stack location')), null);
  const execute = new Function('"use strict"; return (async () => {\nconsole.log("first");\nthrow new Error("boom");\n})();\n//# sourceURL=metaroom-code-lab-user.js');
  return assert.rejects(execute(), (error) => getCodeLabErrorLine(error) === 2);
});

test('Code Lab runs JavaScript against the local avatar and creates disposable objects', async () => {
  const hooks = createHooks();
  const group = new THREE.Group();
  const player = { group: new THREE.Group() };
  const runtime = createCodeLabRuntime({ group, player, hooks });
  const error = await runtime.run(`
    const cube = objects.box({ x: 1, y: 0.5, z: -2, color: 0xffaa33 });
    cube.move({ x: 1, y: 0, z: 0 });
    cube.rotate(45);
    cube.scale(1.5);
    await avatar.turn(90);
  `);
  assert.equal(error, null);
  assert.equal(group.children.length, 1);
  assert.ok(Math.abs(group.children[0].position.x - 2) < 1e-6);
  assert.ok(Math.abs(group.children[0].rotation.y - Math.PI / 4) < 1e-6);
  assert.ok(Math.abs(group.children[0].scale.x - 1.5) < 1e-6);
  assert.ok(Math.abs(player.group.rotation.y + Math.PI / 2) < 1e-6);
  runtime.objects.clear();
  assert.equal(group.children.length, 0);
  const walking = runtime.run('await avatar.walk(0.5);');
  assert.equal(hooks.applyFilters('input:move', { forward: 0, right: 0 }).forward, 1);
  for (let i = 0; i < 5; i++) hooks.emit('simulation:tick', 0.1);
  assert.equal(await walking, null);
  assert.equal(hooks.applyFilters('input:move', { forward: 0, right: 0 }).forward, 0);
  runtime.dispose();
});


test('Code Lab animates object position, rotation and scale on simulation ticks', async () => {
  const hooks = createHooks();
  const group = new THREE.Group();
  const runtime = createCodeLabRuntime({ group, player: { group: new THREE.Group() }, hooks });
  const execution = runtime.run(`
    const orb = objects.sphere({ x: 0, y: 1, z: -2 });
    await orb.animate({
      position: { x: 2, y: 1, z: -2 },
      rotation: { y: 90 },
      scale: 2
    }, { duration: 1, easing: 'linear' });
  `);
  assert.equal(group.children.length, 1);
  for (let i = 0; i < 5; i++) hooks.emit('simulation:tick', 0.1);
  assert.ok(Math.abs(group.children[0].position.x - 1) < 1e-6);
  for (let i = 0; i < 5; i++) hooks.emit('simulation:tick', 0.1);
  assert.equal(await execution, null);
  assert.ok(Math.abs(group.children[0].position.x - 2) < 1e-6);
  assert.ok(Math.abs(group.children[0].rotation.y - Math.PI / 2) < 1e-6);
  assert.ok(Math.abs(group.children[0].scale.x - 2) < 1e-6);
  runtime.dispose();
});

test('Code Lab stop cancels an active object animation', async () => {
  const group = new THREE.Group();
  const runtime = createCodeLabRuntime({ group, player: { group: new THREE.Group() } });
  const logs = [];
  const execution = runtime.run(`
    const orb = objects.sphere();
    await orb.animate({ position: { x: 3, y: 1, z: -2 } }, { duration: 5 });
    console.log('must not run');
  `, { onLog: entry => logs.push(entry) });
  runtime.stop();
  const error = await execution;
  assert.equal(error?.message, 'Execution stopped');
  assert.deepEqual(logs, []);
  runtime.dispose();
});


test('Code Lab runs on the main thread with direct avatar access', async () => {
  const logs = [];
  const player = { group: new THREE.Group() };
  player.group.position.set(1, 2, 3);
  const runtime = createCodeLabRuntime({ group: new THREE.Group(), player });
  const error = await runtime.run(
    "console.log('ready'); console.log(avatar.position().join(',')); console.log(player.group === avatar.group);",
    { onLog: entry => logs.push(entry.text) }
  );
  assert.equal(error, null);
  assert.deepEqual(logs, ['ready', '1,2,3', 'true']);
  runtime.dispose();
});

test('Code Lab UI host creates text and routes button callbacks in fallback runtime', async () => {
  const calls = [];
  let emit;
  const uiHost = {
    createPanel(id, options, onEvent) { calls.push(['create', id, options]); emit = onEvent; },
    addElement(id, element) { calls.push(['add', id, element]); },
    clearPanel(id) { calls.push(['clear', id]); },
    removePanel(id) { calls.push(['remove', id]); },
    dispose() { calls.push(['dispose']); }
  };
  const logs = [];
  const runtime = createCodeLabRuntime({
    group: new THREE.Group(), player: { group: new THREE.Group() }, uiHost
  });
  const error = await runtime.run(`
    const panel = ui.panel({ title: 'Score' });
    await panel.text('Score: 0');
    await panel.button('Start', () => console.log('started'));
  `, { onLog: entry => logs.push(entry) });
  assert.equal(error, null);
  assert.equal(calls.filter(call => call[0] === 'add').length, 2);
  emit('callback-1');
  assert.equal(logs.at(-1).text, 'started');
  runtime.dispose();
  assert.ok(calls.some(call => call[0] === 'dispose'));
});


test('Code Lab UI buttons call callbacks after the program completes', async () => {
  const logs = [];
  let emit;
  const uiHost = {
    createPanel(id, options, onEvent) { emit = onEvent; },
    addElement() {},
    clearPanel() {}, removePanel() {},
    hasPanels: () => true, dispose() {}
  };
  const runtime = createCodeLabRuntime({
    group: new THREE.Group(), player: { group: new THREE.Group() }, uiHost
  });
  const error = await runtime.run(
    "const panel = ui.panel({ title: 'Test' }); panel.button('Go', () => console.log('clicked'));",
    { onLog: entry => logs.push(entry.text) }
  );
  assert.equal(error, null);
  emit('callback-1');
  assert.deepEqual(logs, ['clicked']);
  runtime.dispose();
});


test('Code Lab exposes keyboard state through input', async () => {
  const logs = [];
  const runtime = createCodeLabRuntime({
    group: new THREE.Group(), player: { group: new THREE.Group() }
  });
  const error = await runtime.run(
    "console.log(input.isKeyDown('Space')); console.log(input.keys instanceof Set);",
    { onLog: entry => logs.push(entry.text) }
  );
  assert.equal(error, null);
  assert.deepEqual(logs, ['false', 'true']);
  runtime.dispose();
});

test('Code Lab captures console output without exposing the host console', async () => {
  const group = new THREE.Group();
  const player = { group: new THREE.Group() };
  const runtime = createCodeLabRuntime({ group, player });
  const entries = [];
  const error = await runtime.run(`
    console.log('hello', 42);
    console.warn('careful');
    console.error({ ready: true });
  `, { onLog: entry => entries.push(entry) });
  assert.equal(error, null);
  assert.deepEqual(entries, [
    { level: 'log', text: 'hello 42' },
    { level: 'warn', text: 'careful' },
    { level: 'error', text: '{"ready":true}' }
  ]);
  runtime.dispose();
});

test('Code Lab stop rejects a pending movement and prevents later statements', async () => {
  const hooks = createHooks();
  const group = new THREE.Group();
  const player = { group: new THREE.Group() };
  const runtime = createCodeLabRuntime({ group, player, hooks });
  const execution = runtime.run('await avatar.walk(5); await avatar.turn(90);');
  assert.equal(hooks.applyFilters('input:move', { forward: 0, right: 0 }).forward, 1);
  runtime.stop();
  const error = await execution;
  assert.equal(error?.message, 'Execution stopped');
  assert.equal(player.group.rotation.y, 0);
  assert.equal(hooks.applyFilters('input:move', { forward: 0, right: 0 }).forward, 0);
  assert.equal(runtime.running, false);
  runtime.dispose();
});


test('Code Lab failures stop movement and release the runtime', async () => {
  const hooks = createHooks();
  const runtime = createCodeLabRuntime({
    group: new THREE.Group(), player: { group: new THREE.Group() }, hooks
  });
  const error = await runtime.run('await wait(0); throw new Error("boom");');
  assert.equal(error?.message, 'boom');
  assert.equal(runtime.running, false);
  assert.equal(hooks.applyFilters('input:move', { forward: 0, right: 0 }).forward, 0);
  runtime.dispose();
});

test('interaction reach is isolated by floor height', () => {
  const groundPlayer = { x: 0, y: 0, z: 0 };
  const upperSeat = { x: 0.5, y: CASINO_UPPER_FLOOR_Y + 0.54, z: 0 };
  const upperPlayer = { x: 0, y: CASINO_UPPER_FLOOR_Y, z: 0 };
  const groundSlot = { x: 0.5, y: 0, z: 0 };
  assert.equal(interactionDistance(groundPlayer, upperSeat), Infinity);
  assert.equal(interactionDistance(upperPlayer, groundSlot), Infinity);
  assert.equal(interactionDistance(upperPlayer, upperSeat), 0.5);
  assert.equal(interactionDistance(groundPlayer, { x: 0.5, y: 1.2, z: 0 }), 0.5);
});

test('every exhibit can be operated and has its text in both languages', (t) => {
  const old = globalThis.document;
  const failures = [];
  t.mock.method(console, 'error', (...args) => failures.push(args.map(String).join(' ')));
  // Code Lab のエディターなど DOM 要素を作る展示もあるので、canvas 専用でなく
  // style / append / addEventListener 等を持つ汎用の偽要素を返す。
  const fakeElement = (tag = 'div') => ({
    tagName: tag.toUpperCase(), width: 0, height: 0, style: {}, dataset: {},
    attributes: {}, children: [], className: '', textContent: '', value: '',
    hidden: false, disabled: false, getContext: context2d, toDataURL: () => 'data:,', click() {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    append(...nodes) { this.children.push(...nodes); },
    appendChild(node) { this.children.push(node); return node; },
    replaceChildren(...nodes) { this.children = [...nodes]; },
    addEventListener() {}, removeEventListener() {},
    setAttribute(key, value) { this.attributes[key] = value; },
    getAttribute(key) { return this.attributes[key] ?? null; },
    removeAttribute(key) { delete this.attributes[key]; },
    remove() {}, focus() {}, click() {}, setRangeText() {},
    querySelectorAll: () => [], cloneNode: () => fakeElement(tag)
  });
  globalThis.document = { createElement: fakeElement, body: fakeElement('body') };
  try {
    const frames = [], keys = new Set(), portals = [];
    let room = AI_TEST_ROOM;
    const localPlayer = { group: new THREE.Group() };
    const upperArm = new THREE.Bone();
    const lowerArm = new THREE.Bone();
    const rightHand = new THREE.Bone();
    upperArm.position.set(0.16, 1.14, 0.02);
    lowerArm.position.set(0.02, -0.24, 0.04);
    rightHand.position.set(0.02, -0.22, 0.04);
    upperArm.add(lowerArm);
    lowerArm.add(rightHand);
    localPlayer.group.add(upperArm);
    localPlayer.avatar = {
      height: 1.6,
      bones: { rightUpperArm: { bone: upperArm }, rightLowerArm: { bone: lowerArm }, rightHand, rightFingers: [] }
    };
    localPlayer.handItems = {
      held: null,
      current() { return this.held; },
      claim(id) { if (this.held && this.held !== id) return false; this.held = id; return true; },
      release(id) { if (this.held === id) this.held = null; }
    };
    localPlayer.playEmote = (id, def) => { localPlayer.emote = { id, def }; };
    const plugins = {
      portal: { room: () => room, add: entry => portals.push(entry) },
      'portal-gate': { create: () => new THREE.Group() },
      'ai-companion': { isEnabled: () => true, isAuto: () => true },
      multiplayer: { isConnected: () => false }
    };
    const screen = createScreen();
    // 展示が標準プラグイン（piano / midi）を登録するので、偽物ではなく
    // 実物のプラグインホストで受け、周りのプラグインだけ差し替える。
    const host = createPluginHost({ player: localPlayer, render: { scene: new THREE.Scene() } });
    host.registries.define('ai-game');
    for (const [id, api] of Object.entries(plugins)) host.use({ id, setup: () => api });
    const roomSeats = installAiTestRoom({
      entities: screen.service,
      invalidate() {},
      scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
      modal: { isOpen: () => false, open() {}, close() {} },
      t: (key) => { keys.add(key); return key; },
      hooks: {
        on: (name, run, options) => {
          if (name === 'frame') frames.push(run);
          return host.hooks.on(name, run, options);
        },
        filter: (name, run, options) => host.hooks.filter(name, run, options),
        guard: (name, run, options) => host.hooks.guard(name, run, options)
      },
      host
    }, new THREE.Group(), true, localPlayer);
    const exhibits = new Map(host.registries.of('interactable').entries());
    const aiGames = new Map(host.registries.of('ai-game').entries());
    const gallery = host.registries.of('room').get(AI_TEST_ROOM);
    assert.ok(gallery.group.getObjectByName('ai-test-room-map-front'));
    assert.ok(gallery.group.getObjectByName('ai-test-room-map-back'));
    const guideMapActions = exhibits.get('ai-test-room-map')?.action();
    assert.equal(guideMapActions?.length, 2, 'the map must register an action from both sides');
    assert.ok(guideMapActions.every(action => action.verb === 'マップを開く'));
    assert.ok(exhibits.size >= 20);
    assert.equal(gallery.group.visible, false);
    assert.deepEqual(gallery.bounds, AI_TEST_BOUNDS);
    assert.equal(gallery.colliders(), gallery.supports());
    assert.ok(gallery.colliders().length > 20);
    assert.deepEqual(portals.map(portal => portal.id), ['to-ai-test-room', 'ai-test-room-to-garden']);
    // The network lab and casino occupy distinct footprints in the west-wing campus.
    const labTarget = exhibits.get('ai-network-server-port').action().target;
    const casinoTarget = exhibits.get('ai-casino-slot-0').action().target;
    assert.ok(casinoTarget.z < labTarget.z - 25);
    assert.ok(casinoTarget.z > AI_TEST_BOUNDS.minZ);
    assert.ok(labTarget.x > AI_TEST_BOUNDS.minX);
    assert.ok(gallery.colliders().some(collider => collider.minX < 30 && collider.maxX < 30));
    // VIP sofa seats must be reachable: a standing point in front of each
    // seat (within sitting range) cannot be inside a mezzanine collider,
    // and mezzanine furniture/guards must not block the ground floor.
    const sofaSeats = roomSeats.filter(seat => seat.kind === 'sofa');
    assert.equal(sofaSeats.length, 6);
    for (const seat of sofaSeats) {
      const standZ = seat.wz + 0.82;
      assert.ok(!gallery.colliders().some(collider =>
        seat.x >= collider.minX && seat.x <= collider.maxX &&
        standZ >= collider.minZ && standZ <= collider.maxZ &&
        (collider.minY ?? -Infinity) <= CASINO_UPPER_FLOOR_Y &&
        (collider.height ?? collider.topY ?? Infinity) > CASINO_UPPER_FLOOR_Y + 0.5),
      'sofa seat approach must be clear');
    }
    for (const guard of gallery.colliders().filter(c => c.id?.startsWith('casino-mezzanine-guard'))) {
      assert.equal(guard.minY, CASINO_UPPER_FLOOR_Y);
    }
    // The entrance has no door leaves or low wall panels across its 3.6 m opening.
    const doorwayX = AI_TEST_ORIGIN.x - 29.75;
    const containsDoorPoint = (collider, pointX, pointZ) =>
      pointX >= collider.minX && pointX <= collider.maxX &&
      pointZ >= collider.minZ && pointZ <= collider.maxZ && (collider.topY ?? 0) > 1.6;
    for (const dz of [-19.25, -18, -16.75]) {
      assert.ok(!gallery.colliders().some(collider =>
        containsDoorPoint(collider, doorwayX, AI_TEST_ORIGIN.z + dz)),
      'the doorway must stay clear from jamb to jamb');
    }
    // The cable interaction point must be outside the table's collision footprint.
    const cableTarget = exhibits.get('ai-network-cable').action().target;
    assert.ok(cableTarget.z > AI_TEST_ORIGIN.z - 22.1);
    // Picking up the patch lead plays a grip pose and attaches a visible RJ45 cable prop to the right hand.
    exhibits.get('ai-network-cable').action().run();
    assert.equal(localPlayer.emote.id, 'network-hold-lan-cable');
    assert.equal(localPlayer.handItems.current(), 'network-lan-cable');
    assert.equal(localPlayer.emote.def.showHands, true);
    assert.ok(localPlayer.emote.def.grip(0) > 0.9);
    localPlayer.emote.def.aim(0, {
      actor: localPlayer.group, rig: localPlayer.avatar.bones, height: localPlayer.avatar.height
    });
    const heldCable = rightHand.children.find(child => child.name === 'ai-network-held-lan-cable');
    assert.ok(heldCable?.visible);
    assert.ok(heldCable.children.some(child => child.geometry?.type === 'TubeGeometry'));
    exhibits.get('ai-network-server-port').action().run();
    assert.equal(heldCable.visible, true, 'the avatar keeps holding the free connector after the first end is plugged');
    assert.equal(localPlayer.handItems.current(), 'network-lan-cable');
    const hangingLead = heldCable.children.find(child => child.geometry?.type === 'TubeGeometry');
    assert.ok(hangingLead?.visible, 'a live cable segment must run from the plugged port to the hand');
    for (const frame of frames) frame(0.1);
    assert.ok(hangingLead.geometry.parameters.path.getLength() > 0.5,
      'the held cable segment must span the distance to the first port');
    exhibits.get('ai-network-switch-port-1').action().run();
    assert.equal(heldCable.visible, false);
    assert.equal(localPlayer.handItems.current(), null);
    assert.equal(localPlayer.emote.id, null);
    assert.equal(exhibits.get('ai-network-server-port').action().name, 'sample.aiTest.network.status.link');
    assert.equal(exhibits.get('ai-network-switch-port-1').action().name, 'sample.aiTest.network.status.link');
    // Advance the actual visible gallery; hidden-room frame guards must not
    // mask missing references or broken animation bindings after extraction.
    gallery.group.visible = true;
    const reaction = aiGames.get('ai-test-reaction-table');
    const flock = aiGames.get('ai-test-flock-lantern');
    assert.ok(reaction && flock);
    assert.equal(reaction.active(), false);
    assert.equal(flock.active(), false);
    // Only the exhibit the visitor approaches may take over the companion.
    localPlayer.group.position.set(90.5, 0, -41.5);
    assert.equal(reaction.active(), true);
    assert.equal(flock.active(), false);
    assert.equal(reaction.update({ position: new THREE.Vector3(90.5, 0, -39.8) }, 'auto', 1 / 60).order, 'follow');
    assert.equal(reaction.present(), true);
    localPlayer.group.position.set(89.5, 0, -74.5);
    assert.equal(reaction.active(), false);
    assert.equal(flock.active(), true);
    assert.equal(flock.update({ position: new THREE.Vector3(89.5, 0, -72.9) }, 'auto', 1 / 60).order, 'follow');
    assert.equal(flock.present(), true);
    localPlayer.group.position.set(0, 0, 0);
    // Purchase flow: buy at the terminal, the cardboard box arrives, and
    // while carried it must follow the avatar instead of staying on the
    // delivery pad. Its own prompt also steps aside while carried so the
    // grid cell's install prompt can win.
    assert.equal(exhibits.get('ai-network-box').action().available(), false);
    exhibits.get('ai-network-buy').action().run();
    assert.equal(exhibits.get('ai-network-box').action().available(), true);
    exhibits.get('ai-network-box').action().run();
    assert.equal(exhibits.get('ai-network-box').action().available(), false);
    localPlayer.group.position.set(AI_TEST_ORIGIN.x - 38, 0, AI_TEST_ORIGIN.z - 13);
    localPlayer.group.rotation.y = 0;
    for (const frame of frames) frame(0.1);
    const carriedTarget = exhibits.get('ai-network-box').action().target;
    assert.ok(Math.abs(carriedTarget.x - (AI_TEST_ORIGIN.x - 38)) < 0.01);
    assert.ok(Math.abs(carriedTarget.z - (AI_TEST_ORIGIN.z - 13 + 0.62)) < 0.01);
    exhibits.get('ai-network-grid-0').action().run();
    // Keep the avatar inside the gallery bounds: a carried box follows it,
    // and every exhibit target is asserted to stay in bounds below.
    localPlayer.group.position.set(AI_TEST_ORIGIN.x, 0, AI_TEST_ORIGIN.z);
    for (const [id, { action }] of exhibits) {
      for (let i = 0; i < 3; i++) {
        const offered = action();
        // Some interactables expose multiple sides or controls from one registration.
        const actions = Array.isArray(offered) ? offered : offered ? [offered] : [];
        if (!actions.length) {
          // The rewind is offered only while an echo is replaying.
          if (offered === null && ['ai-test-shadow-relay-rewind', 'ai-test-shadow-relay-speed'].includes(id)) break;
          // An empty memory cannot be loaded.
          if (offered === null && /^ai-test-resonance-memory-\d+-load$/.test(id)) break;
          break;
        }
        for (const { target, name, verb, run } of actions) {
          assert.ok(name && verb, id);
          assert.ok(target.x > AI_TEST_BOUNDS.minX && target.x < AI_TEST_BOUNDS.maxX && target.z > AI_TEST_BOUNDS.minZ && target.z < AI_TEST_BOUNDS.maxZ, id);
          run();
          screen.tick();
          for (let j = 0; j < 10; j++) for (const frame of frames) frame(0.1);
        }
      }
    }
    assert.deepEqual(failures, [], '展示の処理が内部で失敗していない');
    for (const name of ['ja_jp', 'en_us']) {
      const texts = language(name);
      assert.deepEqual([...keys].filter((key) => !texts[key]), [], name);
    }
    room = 'garden';
    assert.ok([...exhibits.values()].every(({ action }) => action() === null));
  } finally { globalThis.document = old; }
});


test('casino mezzanine has a continuous walkable stair and an elevated floor', () => {
  const supports = createCasinoVerticalSupports({ x: 80, z: -75 });
  assert.equal(supports.length, CASINO_STAIR_STEPS + 1);
  assert.equal(supports[0].topY, CASINO_UPPER_FLOOR_Y);
  assert.ok(supports[0].minY > 0, 'upper floor has a physical underside');
  const stairs = supports.slice(1);
  assert.ok(Math.abs(stairs[0].topY - CASINO_UPPER_FLOOR_Y / CASINO_STAIR_STEPS) < 1e-9);
  assert.ok(Math.abs(stairs.at(-1).topY - CASINO_UPPER_FLOOR_Y) < 1e-9);
  for (let i = 1; i < stairs.length; i++) {
    assert.ok(stairs[i].topY > stairs[i - 1].topY);
    assert.ok(stairs[i].maxZ - stairs[i - 1].minZ >= 2 * 0.08 - 1e-9, 'adjacent supports overlap');
  }
  assert.ok(stairs.every(step => Math.abs(step.maxX - step.minX - CASINO_STAIR_WIDTH) < 1e-9));
  assert.ok(stairs.every(step => Math.abs((step.maxZ - step.minZ) - (CASINO_STAIR_TREAD + 0.16)) < 1e-9));
  assert.ok(CASINO_STAIR_RISE <= 0.12, 'each riser must stay within the movement system walking step height');
});


test('mezzanine furniture colliders are vertically isolated from the ground floor', () => {
  const table = liftCasinoCollider({ height: 0.56 });
  assert.equal(table.minY, CASINO_UPPER_FLOOR_Y);
  assert.equal(table.height, CASINO_UPPER_FLOOR_Y + 0.56);
  const sofaSeat = liftCasinoCollider({ minY: 0.45, topY: 0.54 });
  assert.equal(sofaSeat.minY, CASINO_UPPER_FLOOR_Y + 0.45);
  assert.equal(sofaSeat.topY, CASINO_UPPER_FLOOR_Y + 0.54);
});

test('casino promenade entrance stays open and unobstructed', () => {
  const boxes = createCasinoCollisionBoxes({ x: 80, z: -75 });
  const doorwayX = 80 - 6.45;
  const doorwayPoints = [-19.25, -18, -16.75].map(dz => ({ x: doorwayX, z: -75 + dz }));
  for (const point of doorwayPoints) {
    assert.ok(!boxes.some(box =>
      point.x >= box.minX && point.x <= box.maxX &&
      point.z >= box.minZ && point.z <= box.maxZ && box.height > 1.6
    ), 'casino entrance must remain clear from outside to inside');
  }
});

test('a slot cabinet accepts only one spin until its reels stop', () => {
  const slot = { spinning: 0, spinElapsed: 9, spinTargets: ['first result'] };
  assert.equal(tryStartCasinoSlotSpin(slot), true);
  assert.equal(slot.spinning, 2.25);
  assert.equal(slot.spinElapsed, 0);
  const originalTargets = slot.spinTargets;
  assert.equal(tryStartCasinoSlotSpin(slot), false);
  assert.equal(slot.spinTargets, originalTargets);
  slot.spinning = 0;
  assert.equal(tryStartCasinoSlotSpin(slot), true);
});

test('Code Lab examples all run and wait works without moving', async () => {
  const { CODE_LAB_EXAMPLES } = await import('../rooms/ai-test-room/code-lab.js');
  assert.ok(CODE_LAB_EXAMPLES.length >= 4);
  for (const example of CODE_LAB_EXAMPLES) {
    const hooks = createHooks();
    const group = new THREE.Group();
    const player = { group: new THREE.Group() };
    const uiHost = {
      createPanel() {}, addElement() {}, clearPanel() {}, removePanel() {},
      hasPanels() { return false; }, dispose() {}
    };
    const runtime = createCodeLabRuntime({ group, player, hooks, uiHost });
    const ticking = setInterval(() => hooks.emit('simulation:tick', 0.1), 5);
    try {
      assert.equal(await runtime.run(example.code), null, example.title);
    } finally { clearInterval(ticking); runtime.dispose(); }
  }
});


test('Code Lab wait and object creation have no range limits', async () => {
  const logs = [];
  const runtime = createCodeLabRuntime({
    group: new THREE.Group(), player: { group: new THREE.Group() }
  });
  const error = await runtime.run(
    'await wait(0); const b = objects.box({ x: 99 }); b.move({ x: 1 }); console.log(b.position()[0]);',
    { onLog: entry => logs.push(entry.text) }
  );
  assert.equal(error, null);
  assert.deepEqual(logs, ['100']);
  runtime.dispose();
});

test('Code Lab physics API configures gravity, impulses, forces and velocity', async () => {
  const hooks = createHooks();
  const group = new THREE.Group();
  const runtime = createCodeLabRuntime({ group, player: { group: new THREE.Group() }, hooks });
  const error = await runtime.run(`
    const ball = objects.sphere({ x: 0, y: 3, z: -3 });
    ball.physics({ mass: 2, gravity: 0, restitution: 0.8, friction: 0.2 });
    ball.velocity({ x: 1, y: 0, z: 0 });
    ball.applyImpulse({ x: 2, y: 4, z: 0 });
    ball.applyForce({ x: 2, y: 0, z: 0 });
  `);
  assert.equal(error, null);
  hooks.emit('simulation:tick', 0.05);
  const ball = group.children[0];
  assert.ok(Math.abs(ball.position.x - 0.1025) < 1e-6);
  assert.ok(Math.abs(ball.position.y - 3.1) < 1e-6);
  runtime.dispose();
});

test('Code Lab physics drops objects, stacks, and collapses offset stacks', async () => {
  const hooks = createHooks();
  const group = new THREE.Group();
  const runtime = createCodeLabRuntime({ group, player: { group: new THREE.Group() }, hooks });
  await runtime.run(`
    objects.box({ x: -2, y: 2, z: -3 });
    objects.box({ x: 0, y: 0.33, z: -3 });
    objects.box({ x: 0, y: 0.99, z: -3 });
    objects.box({ x: 2, y: 0.33, z: -3 });
    objects.box({ x: 2.55, y: 0.99, z: -3 });
  `);
  for (let i = 0; i < 240; i++) hooks.emit('simulation:tick', 1 / 60);
  const ys = group.children.map(m => m.position.y).sort((a, b) => a - b);
  // 落ちた箱と崩れた箱は床（中心0.325）、そろった塔の上段だけ高い
  assert.ok(ys.filter(y => Math.abs(y - 0.325) < 0.05).length >= 4, JSON.stringify(ys));
  assert.ok(ys.at(-1) > 0.9, JSON.stringify(ys));
  const snap = runtime.snapshot();
  assert.equal(snap.boxes, 5);
  assert.ok(snap.maxTop > 1.2);
  runtime.dispose();
});

test('Code Lab missions teach concepts with incomplete starters and useful hints', async () => {
  const { CODE_LAB_CHALLENGES } = await import('../rooms/ai-test-room/code-lab.js');
  assert.equal(CODE_LAB_CHALLENGES.length, 3);
  for (const mission of CODE_LAB_CHALLENGES) {
    assert.ok(mission.concept);
    assert.ok(mission.goal);
    assert.ok(mission.hint);
    assert.ok(mission.starter.length > 0);
  }
  assert.match(CODE_LAB_CHALLENGES[0].starter, /i < 3/);
  assert.match(CODE_LAB_CHALLENGES[1].starter, /i < 4/);
  assert.match(CODE_LAB_CHALLENGES[2].starter, /i < 5/);
  const tower = Array.from({ length: 5 }, (_, i) => ({ x: 0, y: 0.33 + i * 0.66, z: -3 }));
  assert.equal(evaluateCodeLabChallenge('tower-5', { boxes: 5, maxTop: 3.2, boxPositions: tower }).passed, true);
  assert.equal(evaluateCodeLabChallenge('tower-5', {
    boxes: 5, maxTop: 3.2, boxPositions: tower.map((point, i) => ({ ...point, x: i }))
  }).passed, false);
  const circle = Array.from({ length: 8 }, (_, i) => ({
    x: Math.cos(i / 8 * Math.PI * 2) * 1.8,
    y: 0.5,
    z: -3 + Math.sin(i / 8 * Math.PI * 2) * 1.8
  }));
  assert.equal(evaluateCodeLabChallenge('circle-8', { spheres: 8, spread: 3.6, spherePositions: circle }).passed, true);
  assert.equal(evaluateCodeLabChallenge('circle-8', {
    spheres: 8, spread: 3.6, spherePositions: circle.map((point, i) => ({ ...point, z: -3 }))
  }).passed, false);
  assert.equal(evaluateCodeLabChallenge('many-10', { objectCount: 10 }).passed, true);
  assert.equal(evaluateCodeLabChallenge('nope', {}).passed, false);
});


test('Code Lab editor offers API completions and signature help', async () => {
  assert.ok(getCodeLabCompletions('objects.bo').some(item => item.label === 'box'));
  assert.ok(getCodeLabCompletions('avatar.tu').some(item => item.label === 'turn'));
  assert.ok(getCodeLabCompletions('Math.co').some(item => item.label === 'cos'));
  assert.equal(getCodeLabCompletions('objects.unknown').length, 0);
  assert.match(getCodeLabSignatureHelp('objects.box('), /options/);
  assert.match(getCodeLabSignatureHelp('avatar.turn('), /degrees/);
  assert.match(getCodeLabSignatureHelp('input.isKeyDown('), /key/);
  assert.equal(getCodeLabSignatureHelp('const value = 1;'), null);
});

test('Code Lab syntax highlighting escapes source and marks JavaScript tokens', async () => {
  const { html } = { html: highlightCodeLabSyntax('const box = objects.box({ x: 1 }); // <tag>') };
  assert.match(html, /cl-keyword/);
  assert.match(html, /cl-api/);
  assert.match(html, /cl-number/);
  assert.match(html, /&lt;tag&gt;/);
  assert.doesNotMatch(html, /<tag>/);
});

test('Code Lab object mutations invalidate rendering and removal is idempotent', async () => {
  const group = new THREE.Group();
  let invalidations = 0;
  const runtime = createCodeLabRuntime({
    group,
    player: { group: new THREE.Group() },
    invalidate: () => { invalidations++; }
  });
  const error = await runtime.run(`
    const cube = objects.box();
    cube.move({ x: 1, y: 0, z: 0 });
    cube.rotate(45);
    cube.scale(1.5);
    cube.remove();
    cube.remove();
  `);
  assert.equal(error, null);
  assert.equal(runtime.objectCount, 0);
  assert.equal(group.children.length, 0);
  assert.ok(invalidations >= 5);
  runtime.dispose();
});

test('Code Lab UI callbacks can use avatar APIs after the main program completes', async () => {
  const hooks = createHooks();
  let emit;
  const uiHost = {
    panels: new Set(),
    createPanel(id, options, onEvent) { this.panels.add(id); emit = onEvent; },
    addElement() {},
    clearPanel() { return true; },
    removePanel(id) { this.panels.delete(id); return true; },
    hasPanels() { return this.panels.size > 0; },
    dispose() { this.panels.clear(); }
  };
  const logs = [];
  const runtime = createCodeLabRuntime({
    group: new THREE.Group(),
    player: { group: new THREE.Group() },
    hooks,
    uiHost
  });
  const error = await runtime.run(`
    const panel = ui.panel({ title: 'Controls' });
    await panel.button('Walk', async () => {
      await avatar.walk(0.1);
      console.log('walked');
    });
  `, { onLog: entry => logs.push(entry) });
  assert.equal(error, null);
  assert.equal(runtime.running, false);
  const callback = emit('callback-1');
  hooks.emit('simulation:tick', 0.1);
  await callback;
  assert.equal(logs.at(-1).text, 'walked');
  runtime.dispose();
});


test('Code Lab passes functions and objects to plugin APIs directly', async () => {
  const logs = [];
  const context = { plugins: new Map([['plugin', { method: fn => fn() }]]) };
  const runtime = createCodeLabRuntime({
    group: new THREE.Group(), player: { group: new THREE.Group() }, context
  });
  const error = await runtime.run(
    "console.log(await metaroom.call('plugin', 'method', () => 'direct'));",
    { onLog: entry => logs.push(entry.text) }
  );
  assert.equal(error, null);
  assert.deepEqual(logs, ['direct']);
  runtime.dispose();
});

test('AIルームの壁は三人称カメラ用のカット情報を持つ', () => {
  const group = new THREE.Group();
  const wallMaterial = new THREE.MeshBasicMaterial();
  const built = buildLayout({
    x: AI_TEST_ORIGIN.x, z: AI_TEST_ORIGIN.z,
    box(dx, y, dz, width, height, depth, material) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
      mesh.position.set(AI_TEST_ORIGIN.x + dx, y, AI_TEST_ORIGIN.z + dz);
      group.add(mesh);
      return mesh;
    },
    material: () => wallMaterial
  });
  assert.ok(built.partitions.length > 0);
  assert.ok(built.cameraCutaways.length >= built.partitions.length);
  for (const part of built.cameraCutaways) {
    assert.ok(part.object.isMesh);
    assert.ok(part.lower.isMesh);
    assert.equal(part.lower.visible, false);
    assert.ok(part.bounds.min.y === 0 && part.bounds.max.y === 3);
  }
});

test('present omikuji draws every tier with category grades', async () => {
  const { drawFortune, isValidFortune, normalizeCollection, getSeasonCountdown } = await import('../rooms/ai-test-room/new-year-tree.js');
  assert.equal(drawFortune(() => 0).id, 'daikichi');
  assert.equal(drawFortune(() => 0.999).id, 'kyo');
  const sample = drawFortune(() => 0.2);
  assert.equal(isValidFortune(sample), true);
  assert.equal(isValidFortune({ ...sample, grades: ['◎'] }), false);
  assert.equal(isValidFortune({ ...sample, luckyItem: 6 }), false);
  assert.equal(isValidFortune({ ...sample, message: -1 }), false);
  assert.equal(isValidFortune(null), false);
  assert.deepEqual(normalizeCollection({ drawn: 12, daikichi: 4, tiers: ['kyo', 'kyo', 'unknown', 'daikichi'] }), {
    drawn: 12, daikichi: 4, tiers: ['daikichi', 'kyo']
  });
  assert.deepEqual(normalizeCollection({ drawn: -1, daikichi: 99, tiers: 'invalid' }), {
    drawn: 0, daikichi: 0, tiers: []
  });
  assert.deepEqual(getSeasonCountdown(new Date(2026, 11, 25)), { christmas: 0, newYear: 7 });
  assert.deepEqual(getSeasonCountdown(new Date(2027, 0, 1)), { christmas: 358, newYear: 0 });
  const seen = new Set();
  for (let i = 0; i < 2000; i++) {
    const fortune = drawFortune();
    seen.add(fortune.id);
    assert.equal(fortune.grades.length, 5);
    assert.ok(fortune.grades.every(grade => ['◎', '○', '△', '×'].includes(grade)));
  }
  assert.equal(seen.size, 6);
});
