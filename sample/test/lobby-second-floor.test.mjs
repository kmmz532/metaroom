import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  LANDING_Y, LOBBY_CEILING, LOBBY_FLOOR_Y, MEZZANINE, MEZZANINE_POLYGON,
  MEZZANINE_RAIL_PATH, STAIR, TOP_LANDING, TURN_LANDING,
  secondFloorColliders, stairSteps, stepHeight
} from '../rooms/lobby/second-floor.js';
import { HOTEL_ENTRANCE } from '../rooms/lobby/doorway.js';
import { DOOR_OPENING } from '../../extrapack/src/rooms/shared/doorway.js';
import { createLStairs, createRailing } from '../../src/plugins/stairs/index.js';
import { createMovement } from '../../src/player/movement.js';
import { createHooks } from '../../src/plugins.js';

const buildStairs = () => createLStairs({
  height: LOBBY_FLOOR_Y, steps: STAIR.steps, lowerSteps: STAIR.lowerSteps,
  tread: STAIR.tread, width: STAIR.width,
  position: [STAIR.entryX, 0, STAIR.laneCenterZ], turn: 'left',
  railing: 'both', upperOuterRail: false, runner: true
});
const buildMezzanineRail = () => createRailing(
  [{ id: 'lobby-mezzanine-rail', points: MEZZANINE_RAIL_PATH }],
  { idPrefix: 'lobby-mezzanine', curb: true });

test('lobby L stairs rise in climbable steps to the second floor', () => {
  assert.ok(stepHeight <= 0.12, `step ${stepHeight} exceeds climbable 0.12`);
  const steps = stairSteps();
  assert.equal(steps.length, 26);
  assert.equal(steps.filter((s) => s.flight === 'lower').length, 6);
  assert.equal(steps.filter((s) => s.flight === 'upper').length, 20);
  assert.ok(Math.abs(steps.at(-1).topY - LOBBY_FLOOR_Y) < 1e-9);
  for (let i = 1; i < steps.length; i++)
    assert.ok(Math.abs(steps[i].topY - steps[i - 1].topY - stepHeight) < 1e-9);
  // 下段は東へ、上段は北へ進む
  assert.ok(steps[5].centerX > steps[0].centerX);
  assert.ok(steps.at(-1).centerZ < steps[6].centerZ);
  assert.equal(STAIR.width, 1.2);
  assert.ok(Math.abs(TURN_LANDING.topY - LANDING_Y) < 1e-9);
  assert.ok(LOBBY_CEILING - LOBBY_FLOOR_Y >= 2.4, 'second floor headroom');
});

test('top landing is deep and the mezzanine corner is chamfered consistently', () => {
  const depth = TOP_LANDING.maxZ - TOP_LANDING.minZ;
  assert.ok(depth >= 1.1, `top landing depth ${depth} is cramped`);
  assert.equal(TOP_LANDING.maxZ, STAIR.topEdgeZ);
  assert.equal(MEZZANINE.maxX, STAIR.innerX, 'mezzanine edge aligns with the stair lane');
  // 面取り: 南縁はx=2.3まで、斜めに(2.7,-2.8)へ。床ポリゴンとコライダーが一致する
  assert.deepEqual(MEZZANINE_POLYGON, [
    [-4, -4], [2.7, -4], [2.7, -2.8], [2.3, -2.4], [-4, -2.4]
  ]);
  const mezz = secondFloorColliders().find((c) => c.id === 'lobby-mezzanine');
  assert.deepEqual(mezz.polygon, MEZZANINE_POLYGON);
  assert.equal(mezz.topY, LOBBY_FLOOR_Y);
  assert.ok(mezz.minY > 2.2, 'walkable underneath');
  // 手すり経路も同じ面取りに沿う
  assert.deepEqual(
    MEZZANINE_RAIL_PATH.map((p) => [p.x, p.z]),
    [[2.7, -2.8], [2.3, -2.4], [-4, -2.4]]);
  const rail = buildMezzanineRail();
  const diagonal = rail.colliders.find((c) => c.id === 'lobby-mezzanine-rail-0-0');
  assert.ok(diagonal?.polygon, 'diagonal rail collider is a polygon along the chamfer');
  assert.equal(diagonal.minY, LOBBY_FLOOR_Y);
  assert.ok(Math.abs(diagonal.topY - (LOBBY_FLOOR_Y + 0.95)) < 1e-9);
  // 縦棒は面取り部の床縁（高さ2.8m）に座る
  for (const b of rail.balusters) assert.equal(b.baseY, LOBBY_FLOOR_Y);
  rail.dispose();
});

test('hotel door and reception are clear of the stair', () => {
  const doorMaxX = HOTEL_ENTRANCE.x + DOOR_OPENING.width / 2;
  assert.ok(doorMaxX < STAIR.innerX, 'door overlaps the stair lane');
  assert.equal(HOTEL_ENTRANCE.x, 0, 'door centred on the rug axis');
  // 受付机（x=1.5,z=-1.5、幅1.65×奥行0.78）は上段レーンと重ならない
  assert.ok(1.5 + 1.65 / 2 < STAIR.innerX + 0.65, 'reception clear of the upper flight');
  assert.ok(STAIR.entryX > 1.0, 'stair entry is reachable from the rug');
  assert.ok(4 - STAIR.southEdgeZ >= 0.4, 'landing keeps clear of the south wall');
});

test('stair handrail meets the mezzanine rail at the chamfer post', () => {
  const stairs = buildStairs();
  const inner = stairs.railing.paths.find((p) => p.id === 'stairs-rail-inner');
  const topPoint = inner.points.at(-1);
  // ローカル座標の上端をワールドへ: (1.14+1.56, 2.8, 2.96-5.8) = (2.7, 2.8, -2.84)
  assert.ok(Math.abs(STAIR.entryX + topPoint.x - 2.7) < 1e-9);
  assert.ok(Math.abs(STAIR.laneCenterZ + topPoint.z - STAIR.topEdgeZ) < 1e-9);
  assert.ok(Math.abs(topPoint.railY - (LOBBY_FLOOR_Y + 0.95)) < 1e-9);
  // メザニン手すりの始点（面取り角の親柱）まで0.04mで、高さが一致する
  const start = MEZZANINE_RAIL_PATH[0];
  assert.ok(Math.abs(start.z - STAIR.topEdgeZ) <= 0.05);
  assert.equal(start.y, LOBBY_FLOOR_Y);
  assert.equal(start.post, true);
  stairs.dispose();
});

// 入口から踊り場で曲がって上踊り場・メザニンまで、実際に歩けるか。
// 移動は本物の createMovement（段差・コライダー込み）でシミュレーションする。
function walkSetup() {
  const stairs = buildStairs();
  const rail = buildMezzanineRail();
  const colliders = [
    ...secondFloorColliders(),
    ...stairs.colliders,
    ...rail.colliders,
    // 受付机と本棚（ロビー本体のコライダーのうち経路に関わる物）
    { minX: 0.675, maxX: 2.325, minZ: -1.89, maxZ: -1.11, topY: 0.86 },
    { minX: -3.9, maxX: -1.7, minZ: -3.95, maxZ: -3.62, minY: LOBBY_FLOOR_Y, topY: LOBBY_FLOOR_Y + 1.9 }
  ];
  const player = new THREE.Group();
  let yaw = 0;
  const movement = createMovement({
    player,
    radius: 0.25,
    world: {
      ceiling: LOBBY_CEILING,
      clampToRoom: (pos, r) => {
        pos.x = Math.max(-4 + r, Math.min(4 - r, pos.x));
        pos.z = Math.max(-4 + r, Math.min(4 - r, pos.z));
        return true;
      },
      colliders: () => colliders,
      supports: () => colliders.filter((c) => c.topY !== undefined)
    },
    avatarHeight: () => 1.6,
    view: { firstPerson: () => false, secondPerson: () => false, yaw: () => yaw },
    input: { sprintHeld: () => false, setSprintHeld() {}, sneakHeld: () => false, showCrouch() {}, showProne() {} },
    sitting: { state: { active: false, phase: 'none' }, standUp() {} },
    canChangePosture: () => true,
    canLieDown: () => true,
    advanceGait() {},
    playFootstep() {},
    showToast() {},
    t: (key) => key,
    hooks: createHooks(),
    controllers: { values: () => [] }
  });
  const walk = (directionYaw, until, maxFrames = 900) => {
    yaw = directionYaw;
    for (let i = 0; i < maxFrames; i++) {
      movement.updateCrouchJump(1 / 60);
      movement.updatePlayerMovement(1 / 60, { forward: 1, right: 0 });
      if (until(player.position)) return true;
    }
    return until(player.position);
  };
  return { player, movement, walk, dispose: () => { stairs.dispose(); rail.dispose(); } };
}

test('walk from the stair entry, around the landing, to the mezzanine', () => {
  const { player, walk, dispose } = walkSetup();
  player.position.set(0.3, 0, STAIR.laneCenterZ);
  // 東へ下段を上って踊り場の中心へ
  assert.ok(walk(Math.PI / 2, (p) => p.x >= 3.3),
    `stuck on lower flight at ${player.position.x},${player.position.y},${player.position.z}`);
  assert.ok(Math.abs(player.position.y - LANDING_Y) < 0.05,
    `landing height ${player.position.y} != ${LANDING_Y}`);
  // 北へ上段を上って上踊り場へ
  assert.ok(walk(Math.PI, (p) => p.z <= -3.4),
    `stuck on upper flight at ${player.position.x},${player.position.y},${player.position.z}`);
  assert.ok(Math.abs(player.position.y - LOBBY_FLOOR_Y) < 0.05,
    `top landing height ${player.position.y}`);
  // 西へメザニンへ入る（通行口が塞がれていない）
  assert.ok(walk(-Math.PI / 2, (p) => p.x <= 0.2),
    `stuck entering mezzanine at ${player.position.x},${player.position.y},${player.position.z}`);
  assert.ok(Math.abs(player.position.y - LOBBY_FLOOR_Y) < 0.05);
  dispose();
});

test('rails keep the walker from falling off the landing, flight and chamfer', () => {
  const { player, walk, dispose } = walkSetup();
  // 踊り場から南へ: 南縁の手すりで止まり、落ちない
  player.position.set(3.3, LANDING_Y, STAIR.laneCenterZ);
  walk(0, () => false, 240);
  assert.ok(player.position.z < STAIR.southEdgeZ - 0.1,
    `fell south off landing: z=${player.position.z}`);
  assert.ok(Math.abs(player.position.y - LANDING_Y) < 0.05);
  // 上段の途中から西へ: 内側手すりで止まる
  player.position.set(3.3, LANDING_Y + 10 * stepHeight, 0);
  walk(-Math.PI / 2, () => false, 240);
  assert.ok(player.position.x > STAIR.innerX + 0.1,
    `fell west off upper flight: x=${player.position.x}`);
  // メザニンから南東（面取り方向）へ: 斜め手すりで止まる
  player.position.set(2.0, LOBBY_FLOOR_Y, -2.75);
  walk(Math.PI / 4, () => false, 240);
  assert.ok(player.position.x + player.position.z < -0.1 + 0.3,
    `crossed the chamfer rail: ${player.position.x},${player.position.z}`);
  assert.ok(Math.abs(player.position.y - LOBBY_FLOOR_Y) < 0.05);
  dispose();
});
