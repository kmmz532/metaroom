import { performance } from 'node:perf_hooks';
import { arch, cpus, platform, release } from 'node:os';
import { climbBaselineStairs, createHeadlessBaseline } from './headless.js';
import { FIXTURE_VERSION, PROBES } from './world.js';
import { DOOR_ID } from './device-state.js';

const SEED = 20261221;
const OPERATIONS = 10000;
const ROUNDS = 7;
const { actor, spatial, interaction, movement, world, host, door, entities, tick } = createHeadlessBaseline();
const probes = Object.values(PROBES).slice(0, 7);
// Seeded order is the same across current and future implementations.
let seed = SEED;
const indices = Array.from({ length: OPERATIONS }, () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed % probes.length;
});
function measure(operation) {
  const run = () => {
    let checksum = 0;
    for (const i of indices) {
      actor.position.set(...probes[i]);
      checksum += operation() ?? 0;
    }
    return checksum;
  };
  run(); run();
  const samples = [];
  let checksum;
  for (let round = 0; round < ROUNDS; round++) {
    const start = performance.now();
    checksum = run();
    samples.push((performance.now() - start) * 1000 / OPERATIONS);
  }
  samples.sort((a, b) => a - b);
  return { medianUsPerOperation: +samples[Math.floor(samples.length / 2)].toFixed(3),
    minUs: +samples[0].toFixed(3), maxUs: +samples.at(-1).toFixed(3), checksum };
}

// Isolate the scan cost of unrelated registered actions, not rendering/load.
function actionScale(count) {
  const undo = Array.from({ length: count }, (_, i) => {
    const action = { target: { x: 100 + i, y: 0, z: 100 }, name: 'Distant', verb: 'Use', run() {} };
    return host.registries.register('interactable', 'baseline-scale-' + i, { action: () => action });
  });
  try { return measure(() => interaction.find() ? 1 : 0); }
  finally { for (const off of undo.reverse()) off(); }
}

const result = {
  fixtureVersion: FIXTURE_VERSION, seed: SEED, operationsPerRound: OPERATIONS, rounds: ROUNDS,
  environment: { node: process.version, platform: platform(), release: release(), arch: arch(), cpu: cpus()[0]?.model },
  objects: { colliders: world.rooms.lab.colliders.length, surfaces: world.rooms.lab.supports.length, seats: world.rooms.lab.seats.length },
  operations: {
    surface: measure(() => spatial.getCurrentSupport()?.y ?? 0),
    action: measure(() => interaction.find() ? 1 : 0),
    collision: measure(() => { movement.resolveCollisions(actor.position, actor.position.y); return actor.position.x; }),
    doorAction: measure(() => {
      const before = door.state.count;
      void entities.perform(DOOR_ID, 'toggle');
      tick();
      if (door.state.count !== before + 1) throw new Error('Door action failed');
      return Number(door.state.open);
    })
  },
  extraDistantActions: { 100: actionScale(100), 500: actionScale(500) },
  stairs: { finalPosition: climbBaselineStairs(createHeadlessBaseline()), expectedY: 3 },
  observations: Object.fromEntries(Object.entries(PROBES).slice(0, 7).map(([id, pos]) => {
    actor.position.set(...pos);
    return [id, { surface: spatial.getCurrentSupport()?.id ?? null, action: interaction.find()?.name ?? null }];
  }))
};
process.stdout.write(JSON.stringify(result, null, 2) + '\n');
