import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createShojiRun } from '../plugins/which-shoji/game.js';
import { createWhichShoji } from '../rooms/which-shoji/index.js';
import { DISPLAY_POT_SLOT, hasDisplayPot } from '../rooms/which-shoji/display-pot.js';
import { searchInteraction } from '../rooms/which-shoji/container-contents.js';
import { clearApproach } from '../plugins/night-hotel/api/interaction-assist.js';
import { findPath } from '../plugins/ai-companion/path.js';
import { canBlackoutRoom } from '../rooms/which-shoji/layout.js';
import { createShojiSpatialMap } from '../rooms/which-shoji/spatial.js';
import { updateCutaway } from '../rooms/night-hotel/cutaway.js';
import { keyModel, isSharedItemResource } from '../rooms/night-hotel/items.js';
import { chapterAt, createShojiPlan, doorPositions, roomCentre } from '../rooms/which-shoji/layout.js';

test('the streamed world keeps a bounded door set including on checkpoint resume and backward travel', () => {
  const previous = globalThis.document;
  globalThis.document = { createElement() {
    const canvas = { width: 0, height: 0 };
    const context = new Proxy({}, { get: (target, key) => key === 'createRadialGradient' ? () => ({ addColorStop() {} }) :
      ['getImageData', 'createImageData'].includes(key) ? () => ({ data: new Uint8ClampedArray(canvas.width * canvas.height * 4) }) : target[key] ?? (() => {}) });
    canvas.getContext = () => context;
    return canvas;
  } };
  const scene = new THREE.Group(), world = createWhichShoji(scene);
  const camera = { position: { y: 1.5 } }, plan = createShojiPlan(73);
  try {
    world.reset(plan);
    for (const _step of world.build()) { /* exhaust the initial incremental build */ }
    assert.ok(world.terminal());
    assert.equal(world.doors.length, 6);
    assert.equal(world.chests.length, 3);
    // Mats and the underlying wide wooden slabs must not share a top plane.
    // The room is merged by material, so compare the upward faces of the floor.
    let matTop = -Infinity, woodUnderMats = -Infinity, meshes = 0;
    const normal = new THREE.Vector3(), at = new THREE.Vector3();
    scene.updateMatrixWorld(true);
    scene.traverse(node => {
      if (!node.isMesh) return;
      meshes++;
      const { position, normal: normals } = node.geometry.attributes, mat = Boolean(node.material.map) && !node.material.userData.surface;
      for (let n = 0; n < position.count; n++) {
        normal.fromBufferAttribute(normals, n);
        at.fromBufferAttribute(position, n).applyMatrix4(node.matrixWorld);
        if (normal.y < .99 || Math.abs(at.y) > .06) continue;
        if (mat) matTop = Math.max(matTop, at.y);
        else if (Math.abs(at.y) > .0001) woodUnderMats = Math.max(woodUnderMats, at.y < 0 ? at.y : -Infinity);
      }
    });
    assert.ok(Math.abs(matTop) < .001);
    assert.ok(woodUnderMats < matTop - .01);
    // Four rooms of joinery stay within a bounded number of draw calls.
    assert.ok(meshes < 420, String(meshes));
    // From behind, whatever stands between the camera and the player is cut away, and only that.
    const spawn = world.spawn(0), entry0 = () => world.cutawayRooms()[0];
    const centre0 = { x: (world.roomBounds(0, spawn).minX + world.roomBounds(0, spawn).maxX) / 2, z: (world.roomBounds(0, spawn).minZ + world.roomBounds(0, spawn).maxZ) / 2 };
    for (const [dx, dz] of [[6, 0], [-6, 0], [0, 6], [0, -6]]) {
      updateCutaway(world.cutawayRooms(), { x: centre0.x + dx, y: 3.2, z: centre0.z + dz }, { ...centre0, y: 0 }, 1.6, true);
      assert.equal(entry0().roof.visible, false);
      const hidden = entry0().cutaways.filter(part => !part.full.visible);
      assert.ok(hidden.length > 0 && hidden.length < entry0().cutaways.length, [dx, dz].join());
      for (const part of hidden) assert.equal(part.low?.visible ?? true, true);
    }
    updateCutaway(world.cutawayRooms(), { ...centre0, y: 1.5 }, { ...centre0, y: 0 }, 1.6, false);
    assert.ok(entry0().roof.visible && entry0().cutaways.every(part => part.full.visible && !part.low?.visible));
    // Any door of 001 can be walked through into 002; the two that were not chosen stay shut.
    const chain = createShojiSpatialMap(plan);
    for (const [chosen, x] of doorPositions(plan[0]).entries()) {
      world.reset(plan); world.markProgress(1, chosen);
      for (let i = 0; i < 60; i++) world.update(.016, camera, 0);
      assert.deepEqual(world.doors.filter(d => d.room === 0).map(d => d.open), [0, 1, 2].map(i => i === chosen));
      for (let z = -2.4; z > -4.9; z -= .1) {
        const p = chain.point(0, x, z);
        assert.equal(world.colliders().some(b => p.x > b.minX - .24 && p.x < b.maxX + .24 && p.z > b.minZ - .24 && p.z < b.maxZ + .24), false, chosen + ' at ' + z.toFixed(1));
        assert.ok(world.roomAt(p) === 0 || world.roomAt(p) === 1);
      }
    }
    assert.ok(world.entrance());
    world.reset(plan);
    world.markProgress(55);
    for (const i of [1, 2, 50, 51, 49, 0]) {
      world.update(.016, camera, i);
      assert.ok(world.doors.length <= 20);
      for (const door of world.doors) assert.equal(door.correct, plan[door.room].crests[door.index] === plan[door.room].clue || door.room === 0);
    }
    assert.ok(world.terminal());
    // 003 supplies are actually drawn on existing dining tables.
    const supplyRun = createShojiRun(73, 2);
    world.reset(plan, 2);
    const supplyCamera = { position: { ...world.spawn(2), y: 1.5 } };
    world.update(.016, supplyCamera, 2, false, supplyRun);
    const supply = world.chests.find(c => c.room === 2 && c.slot === plan[2].keySlot);
    assert.equal(supply.kind, 'surface');
    assert.ok(supply.loose?.visible);
    assert.ok(supply.lid.getWorldPosition(new THREE.Vector3()).y > .35);
    assert.equal(world.colliders().some(b => supply.target.x > b.minX - .24 && supply.target.x < b.maxX + .24 &&
      supply.target.z > b.minZ - .24 && supply.target.z < b.maxZ + .24), false);
    assert.equal(supplyRun.search(2, supply.slot), 'charm');
    world.update(.016, supplyCamera, 2, false, supplyRun);
    assert.equal(supply.loose.visible, false);
    // Sealed jars only occupy guaranteed supply slots. The actual object is
    // lifted, thrown and shattered before a second interaction can collect it.
    let potChest, potRoom;
    for (let i = 4; i < 100 && !potChest; i++) {
      if (!plan[i].loot || i % 3 !== 1 && i % 7 !== 0) continue;
      world.reset(plan, i);
      potChest = world.chests.find(c => c.room === i && c.kind === 'breakablePot');
      if (potChest) potRoom = i;
    }
    assert.ok(potChest);
    const potRun = createShojiRun(73, potRoom);
    const potCamera = { position: { ...world.spawn(potRoom), y: 1.5 } };
    world.update(.016, potCamera, potRoom, false, potRun);
    const initialY = potChest.lid.position.y;
    assert.equal(potChest.loose, undefined);
    assert.equal(potRun.breakPot(potRoom, (potChest.slot + 1) % 3), false);
    assert.equal(potRun.breakPot(potRoom, potChest.slot), true);
    assert.equal(potRun.breakPot(potRoom, potChest.slot), false);
    world.update(.2, potCamera, potRoom, false, potRun);
    assert.equal(potChest.lid.position.y, initialY);
    world.update(.6, potCamera, potRoom, false, potRun);
    assert.ok(potChest.lid.position.y > initialY);
    world.update(.76, potCamera, potRoom, false, potRun);
    assert.equal(potChest.lid.visible, false);
    assert.ok(potChest.pot.shards.every(shard => shard.visible));
    assert.equal(potChest.pot.justImpacted, true);
    assert.equal(potChest.potReady, false);
    world.update(.3, potCamera, potRoom, false, potRun);
    assert.ok(potChest.potReady && potChest.loose.visible);
    assert.equal(potChest.pot.justImpacted, false);
    assert.deepEqual(potRun.inventory, []);
    const mirror = createShojiRun(73, potRoom);
    assert.ok(mirror.applySnapshot(potRun.snapshot()));
    assert.ok(mirror.potBroken(potRoom, potChest.slot));
    const item = potRun.visibleSupply(potRoom, potChest.slot);
    assert.notEqual(item, 'empty');
    assert.equal(potRun.search(potRoom, potChest.slot), item);
    world.update(.016, potCamera, potRoom, false, potRun);
    assert.equal(potChest.loose.visible, false);
    assert.equal(potRun.search(potRoom, potChest.slot), null);
    // Reloaded rooms reconstruct the shards and item without replaying break audio.
    world.reset(plan, potRoom);
    world.update(.016, potCamera, potRoom, false, mirror);
    const restored = world.chests.find(c => c.room === potRoom && c.kind === 'breakablePot');
    assert.ok(restored.potReady && restored.loose.visible);
    assert.equal(restored.pot.justImpacted, false);
    world.reset(plan);
    // A missing-crest room shows both wrong crests, one scroll on each wall.
    world.update(.016, camera, 3);
    const hidingSpots = world.shelters.filter(s => s.room === 3);
    // The tea room retains both rear refuges and uses its existing low table.
    assert.deepEqual(hidingSpots.map(s => s.kind).sort(), ['closet', 'screen', 'table']);
    for (const spot of hidingSpots) {
      const explicit = spot.kind !== 'screen';
      assert.equal(world.isHidden(3, { ...spot.position, y: 0 }), !explicit);
      assert.equal(world.isHidden(3, { ...spot.position, y: 0 }, true), true);
      assert.equal(world.isHidden(3, { ...spot.target, y: 0 }, true), false);
      assert.equal(world.colliders().some(b => spot.target.x > b.minX - .24 && spot.target.x < b.maxX + .24 &&
        spot.target.z > b.minZ - .24 && spot.target.z < b.maxZ + .24), false);
      if (explicit) assert.ok(world.colliders().some(b => spot.position.x > b.minX && spot.position.x < b.maxX &&
        spot.position.z > b.minZ && spot.position.z < b.maxZ));
    }
    const table = hidingSpots.find(s => s.kind === 'table');
    assert.ok(table.flap);
    const tableClothHeight = table.flap.position.y;
    world.update(.1, camera, 3, false, null, [], [], [], [{ shelter: table, open: 1, settled: 0 }]);
    assert.ok(table.flap.position.y > tableClothHeight + .1);
    assert.ok(table.flap.scale.y < .2);
    world.update(.1, camera, 3, false, null, [], [], [], [{ shelter: table, open: 0, settled: 1 }]);
    assert.equal(table.flap.scale.y, 1);
    const closet = hidingSpots.find(s => s.kind === 'closet');
    const original = closet.closetDoor.leaf.position.z;
    world.update(.1, camera, 3, false, null, [], [{ ...closet.position, y: 0 }]);
    assert.equal(closet.closetDoor.occupied, true);
    assert.notEqual(closet.closetDoor.leaf.position.z, original);
    world.update(1, camera, 3, true, null, [], []);
    assert.equal(closet.closetDoor.occupied, false);
    assert.equal(closet.closetDoor.leaf.position.z, original);
    // The actual fusuma opens while the visitor is still outside; entering the
    // reserved space is not required to trigger the first movement.
    world.update(.1, camera, 3, false, null, [], [], [], [{ shelter: closet, open: 1 }]);
    assert.equal(closet.closetDoor.occupied, false);
    assert.ok(Math.abs(closet.closetDoor.leaf.position.z - original + closet.closetDoor.travel) < 1e-6);
    world.update(.1, camera, 3, false, null, [], [{ ...closet.position, y: 0 }], [], [{ shelter: closet, open: 0 }]);
    world.update(.1, camera, 3, false, null, [], [{ ...closet.position, y: 0 }]);
    assert.equal(closet.closetDoor.leaf.position.z, original);
    // A passing threat changes physical lamp emission and room light, and
    // makes nearby lanterns/shoji move (without baking their transforms).
    const roomRecord = world.cutawayRooms().find(record => record.shelters.includes(closet));
    const safeCamera = { position: { ...world.spawn(3), y: 1.5 } };
    world.update(1, safeCamera, 3);
    const lights = scene.children.filter(node => node.isPointLight && node.name !== 'which-shoji-portable-light');
    const safeIntensity = lights[1].intensity;
    assert.ok(safeIntensity > 0);
    const danger = createShojiRun(73, 3);
    danger.visit(3); danger.tick(7, { room: 3, cooperative: true });
    assert.equal(danger.encounter.phase, 'passing');
    danger.tick(1.3, { room: 3, cooperative: true });
    world.update(1, safeCamera, 3, false, danger);
    assert.ok(lights[1].intensity < safeIntensity * .1);
    assert.ok(roomRecord.bulb.emissiveIntensity < .04);
    assert.ok(roomRecord.lanterns.some(lamp => Math.abs(lamp.rotation.x) + Math.abs(lamp.rotation.z) > .001));
    const passing = scene.getObjectByName('which-shoji-passing');
    assert.ok(passing.visible);
    const passingAt = passing.getWorldPosition(new THREE.Vector3());
    const sideCamera = { position: { x: passingAt.x + 2, y: 1.5, z: passingAt.z + 1 } };
    world.update(0, sideCamera, 3, false, danger);
    assert.ok(Math.abs(passing.rotation.y - Math.atan2(2, 1)) < 1e-6);
    world.update(.1, safeCamera, 3, true, danger);
    assert.ok(roomRecord.lanterns.every(lamp => lamp.rotation.x === 0 && lamp.rotation.z === 0));
    const portableLight = scene.getObjectByName('which-shoji-portable-light');
    assert.ok(portableLight);
    world.update(.1, camera, 3, true, null, [], [], [{ position: world.spawn(3), seconds: 12 }]);
    assert.ok(portableLight.intensity > 0);
    world.update(.1, camera, 3, true);
    assert.equal(portableLight.intensity, 0);
    // Bedding stays solid outside the explicit hide action, and its exposed
    // approach is clear even after the room and colliders are transformed.
    world.update(.016, camera, 11);
    const futon = world.shelters.find(s => s.room === 11 && s.kind === 'futon');
    assert.ok(futon);
    world.update(.1, camera, 11, false, null, [], [], [], [{ shelter: futon, open: 1, settled: 0 }]);
    assert.ok(futon.quilt.position.y > .3);
    world.update(.1, camera, 11, false, null, [], [], [], [{ shelter: futon, open: 0, settled: 1 }]);
    assert.equal(futon.quilt.scale.y, 2.5);
    assert.equal(world.isHidden(11, { ...futon.position, y: 0 }), false);
    assert.equal(world.isHidden(11, { ...futon.position, y: 0 }, true), true);
    assert.equal(world.isHidden(11, { ...futon.target, y: 0 }, true), false);
    assert.ok(world.colliders().some(b => futon.position.x > b.minX && futon.position.x < b.maxX &&
      futon.position.z > b.minZ && futon.position.z < b.maxZ));
    assert.equal(world.colliders().some(b => futon.target.x > b.minX - .24 && futon.target.x < b.maxX + .24 &&
      futon.target.z > b.minZ - .24 && futon.target.z < b.maxZ + .24), false);
    world.update(.1, camera, 11, true, null, [], [{ ...futon.position, y: 0 }]);
    assert.equal(futon.quilt.scale.y, 2.5);
    world.update(.1, camera, 11, true);
    assert.equal(futon.quilt.scale.y, 1);
    const missingRoom = plan.findIndex((room, i) => i >= 40 && i < 80 && room.mode === 'puzzle' && room.rule === 'missing');
    assert.ok(missingRoom >= 40);
    world.update(.016, camera, missingRoom);
    const wrong = world.doors.filter(d => d.room === missingRoom && !d.correct);
    const scrolls = [];
    scene.traverse(node => {
      if (node.name === 'which-shoji-clue' && Math.abs(node.position.z - roomCentre(missingRoom)) < .2) scrolls.push(node);
    });
    assert.equal(scrolls.length, 2);
    assert.equal(Math.sign(scrolls[0].position.x), -Math.sign(scrolls[1].position.x));
    assert.deepEqual(new Set(scrolls.map(node => node.material)), new Set(wrong.map(door => door.marker.material)));
    world.update(.016, camera, 81);
    const mask = world.doors.find(d => d.room === 81 && !d.correct);
    mask.open = true; mask.timeout = chapterAt(81).wrongSeconds;
    world.update(.15, camera, 81);
    assert.equal(mask.shadow.visible, true);
    assert.ok(mask.shadow.scale.x > 1);
    assert.notEqual(mask.shadow.material, wrong[0].shadow.material);
    world.update(.15, camera, 81, true);
    assert.equal(mask.shadow.scale.x, 1);
    world.update(5, camera, 81);
    assert.equal(mask.shadow.visible, false);
    world.reset(plan, 62);
    const sealRun = createShojiRun(73, 62);
    const sequence = sealRun.plan[62];
    assert.equal(world.doors.filter(d => d.room === 62).length, 5);
    const first = sequence.crests.indexOf(sequence.order[0]);
    assert.equal(sealRun.select(62, first), 'seal');
    world.update(.15, camera, 62, false, sealRun);
    const confirmed = world.doors.find(d => d.room === 62 && d.index === first);
    assert.equal(confirmed.seal.visible, true);
    assert.equal(confirmed.shadow.visible, false);
    assert.ok(world.colliders().includes(confirmed.collision));
    // The real exit must not remain open when selected before the sequence.
    world.reset(plan, 62);
    const wrongRun = createShojiRun(73, 62);
    const final = sequence.crests.indexOf(sequence.clue);
    const premature = world.doors.find(d => d.room === 62 && d.index === final);
    assert.equal(wrongRun.select(62, final), 'wrong');
    premature.open = true; premature.timeout = chapterAt(62).wrongSeconds;
    world.update(1, camera, 62, false, wrongRun);
    assert.equal(premature.shadow.visible, true);
    assert.ok(world.colliders().includes(premature.collision));
    wrongRun.tick(5, { room: 62 });
    world.update(5, camera, 62, false, wrongRun);
    assert.equal(premature.open, false);
    for (const crest of sequence.order) assert.equal(wrongRun.select(62, sequence.crests.indexOf(crest)), crest === sequence.clue ? 'correct' : 'seal');
    world.markProgress(wrongRun.next);
    world.update(1, camera, 62, false, wrongRun);
    assert.equal(world.colliders().includes(premature.collision), false);
    world.reset(plan, 50);
    const chase = createShojiRun(73, 50);
    chase.visit(50); chase.tick(2.5, { room: 50, progress: .4 });
    world.update(.016, camera, 50, false, chase);
    const low = world.colliders().find(c => c.crouchPass);
    assert.ok(low);
    assert.equal(world.colliders(true).some(c => c.crouchPass), false);
    assert.ok(world.lowClearance(createShojiSpatialMap(plan).point(50, 0, -.35)));
    assert.ok(scene.children.some(node => node.visible && typeof node.userData.animate === 'function'));
    // Enter and leave an actual annex without crossing any collider. Its side
    // wall is open only at the doorway, and each search target is accessible.
    const spatial = createShojiSpatialMap(plan);
    const branchRoom = spatial.annexes.findIndex(Boolean);
    const branch = spatial.annexes[branchRoom];
    assert.ok(branchRoom >= 4);
    world.reset(plan, branchRoom);
    world.update(.016, camera, branchRoom);
    const inside = (box, p, radius = 0) => p.x > box.minX - radius && p.x < box.maxX + radius &&
      p.z > box.minZ - radius && p.z < box.maxZ + radius;
    const blocked = (p, radius = 0) => world.colliders().some(box => inside(box, p, radius));
    for (let x = 0; x < branch.inner + branch.width - 1.9; x += .15) {
      const p = spatial.point(branchRoom, branch.side * x, 0);
      assert.equal(world.roomAt(p), branchRoom);
      assert.equal(blocked(p, .24), false, 'branch approach at ' + x);
    }
    assert.ok(blocked(spatial.point(branchRoom, branch.side * branch.inner, 1.5)));
    assert.ok(blocked(spatial.point(branchRoom, branch.side * (branch.inner + branch.width), 0)));
    const chests = world.chests.filter(c => c.room === branchRoom);
    assert.equal(chests.length, 3);
    for (const chest of chests) {
      assert.equal(world.roomAt(chest.target), branchRoom);
      assert.equal(blocked(chest.target, .24), false);
      if (spatial.inAnnex(branchRoom, chest.target)) {
        const local = spatial.local(branchRoom, chest.target);
        for (let t = 0; t <= 1; t += .05) {
          assert.equal(blocked(spatial.point(branchRoom, local.x, local.z * t), .24), false);
        }
        assert.equal(world.surface(chest.target.x, 0, chest.target.z), 'wood');
      }
    }
    assert.deepEqual(world.roomBounds(branchRoom, spatial.point(branchRoom, branch.side * (branch.inner + 1), 0)), branch.bounds);
    world.update(.016, camera, branchRoom + 5);
    assert.ok(world.chests.every(c => c.room !== branchRoom));
    world.update(.016, camera, branchRoom, false, null, [branchRoom + 5]);
    assert.deepEqual(world.chests.filter(c => c.room === branchRoom).map(c => c.target), chests.map(c => c.target));
    // The existing large gallery vase (not the small sealed supply jar) is
    // still on its .874m pedestal, can be reached, and drops real supplies.
    const gallery = plan.findIndex((p, i) => hasDisplayPot(p, spatial.annexes[i]) && !p.threat);
    assert.ok(gallery >= 0);
    const galleryRun = createShojiRun(73, gallery, 'hard');
    world.reset(plan, gallery);
    const galleryCamera = { position: { ...world.spawn(gallery), y: 1.5 } };
    world.update(.016, galleryCamera, gallery, false, galleryRun);
    const exhibit = world.chests.find(c => c.room === gallery && c.slot === DISPLAY_POT_SLOT);
    assert.ok(exhibit);
    const intact = new THREE.Box3().setFromObject(exhibit.lid);
    assert.ok(Math.abs(intact.min.y - .874) < .001);
    assert.ok(Math.abs(intact.max.y - 1.354) < .001);
    assert.ok(!blocked(exhibit.target, .25));
    assert.ok(findPath(world.spawn(gallery), exhibit.target, { bounds: world.nearBounds(gallery), boxes: world.colliders(),
      done: p => Math.hypot(p.x - exhibit.target.x, p.z - exhibit.target.z) <= .4 && clearApproach(p, exhibit.target, world.colliders()) }));
    assert.equal(searchInteraction(galleryRun, exhibit), 'break');
    assert.equal(galleryRun.breakPot(gallery, DISPLAY_POT_SLOT), true);
    assert.equal(searchInteraction(galleryRun, exhibit), null);
    const replay = createShojiRun(73, gallery, 'hard');
    world.update(.016, galleryCamera, gallery, false, replay);
    assert.ok(replay.breakPot(gallery, DISPLAY_POT_SLOT));
    world.update(1.8, galleryCamera, gallery, false, replay);
    assert.ok(!exhibit.lid.visible && exhibit.pot.shards.every(shard => shard.visible));
    assert.ok(exhibit.potReady && exhibit.loose.visible);
    assert.equal(searchInteraction(replay, exhibit), 'search');
    const galleryMirror = createShojiRun(73, gallery, 'hard');
    assert.ok(galleryMirror.applySnapshot(replay.snapshot()));
    world.reset(plan, gallery);
    world.update(.016, galleryCamera, gallery, false, galleryMirror);
    const exhibitRestored = world.chests.find(c => c.room === gallery && c.slot === DISPLAY_POT_SLOT);
    assert.ok(exhibitRestored.potReady && exhibitRestored.loose.visible && !exhibitRestored.lid.visible);
    assert.equal(exhibitRestored.pot.justImpacted, false);
    assert.ok(galleryMirror.search(gallery, DISPLAY_POT_SLOT, 'peer'));
    world.update(.016, galleryCamera, gallery, false, galleryMirror);
    assert.equal(exhibitRestored.loose.visible, false);
    // Wrong-door blackouts occur in numbered passages and key rooms too.
    for (const mode of ['passage', 'key', 'puzzle']) {
      const number = plan.findIndex((p, i) => p.mode === mode && !p.threat && canBlackoutRoom(p, i));
      assert.ok(number >= 0);
      const dark = createShojiRun(73, number, 'hard', () => .99);
      const p = plan[number];
      world.reset(plan, number);
      const at = { position: { ...world.spawn(number), y: 1.5 } };
      const wrong = p.crests.findIndex(c => !p.order.includes(c));
      assert.ok(wrong >= 0);
      assert.equal(dark.select(number, wrong), 'wrong');
      assert.ok(dark.isBlackout(number));
      world.update(.016, at, number, false, dark);
      const lamp = world.lamps.find(l => l.room === number);
      assert.ok(lamp?.fixture.visible);
      assert.ok(!blocked(lamp.target, .25));
      assert.ok(findPath(world.spawn(number), lamp.target, { bounds: world.nearBounds(number), boxes: world.colliders(),
        done: p => Math.hypot(p.x - lamp.target.x, p.z - lamp.target.z) <= 1.25 && clearApproach(p, lamp.target, world.colliders()) }));
      assert.ok(dark.restoreLight(number));
    }
    // The reveal temporarily borrows the hotel's shared key model. Neither
    // collecting it nor dropping its streamed room may dispose its cache.
    const keyRoom = plan.findIndex(room => room.mode === 'key' && !room.threat);
    assert.ok(keyRoom >= 0);
    const sharedKey = new Set();
    keyModel().traverse(node => {
      if (node.geometry) sharedKey.add(node.geometry);
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        if (material) sharedKey.add(material);
      }
    });
    assert.ok(sharedKey.size > 0 && [...sharedKey].every(isSharedItemResource));
    let sharedDisposals = 0;
    const onDispose = () => { sharedDisposals++; };
    for (const resource of sharedKey) resource.addEventListener('dispose', onDispose);
    const revealKey = () => {
      world.reset(plan, keyRoom);
      const run = createShojiRun(73, keyRoom);
      const keyCamera = { position: { ...world.spawn(keyRoom), y: 1.5 } };
      const chest = world.chests.find(c => c.room === keyRoom && c.slot === plan[keyRoom].keySlot);
      world.update(.016, keyCamera, keyRoom, false, run);
      assert.equal(chest.contents, undefined);
      assert.equal(run.openContainer(keyRoom, chest.slot), 'opened');
      assert.equal(run.hasKey(keyRoom), false);
      world.update(.1, keyCamera, keyRoom, false, run);
      assert.ok(chest.contents);
      assert.equal(chest.contents.visible, false);
      assert.equal(chest.contentsReady, false);
      return { run, chest, keyCamera };
    };
    try {
      const { run, chest, keyCamera } = revealKey();
      world.update(2, keyCamera, keyRoom, false, run);
      assert.ok(chest.contents.visible && chest.contentsReady);
      const position = chest.contents.getWorldPosition(new THREE.Vector3());
      world.update(2, keyCamera, keyRoom, false, run);
      assert.ok(chest.contents.visible);
      assert.equal(chest.contents.getWorldPosition(new THREE.Vector3()).distanceTo(position), 0);
      assert.equal(run.hasKey(keyRoom), false);
      const mirror = createShojiRun(73, keyRoom);
      assert.equal(mirror.applySnapshot(run.snapshot()), true);
      world.reset(plan, keyRoom);
      world.update(.016, keyCamera, keyRoom, false, mirror);
      const restored = world.chests.find(c => c.room === keyRoom && c.slot === plan[keyRoom].keySlot);
      assert.ok(restored.contents.visible && restored.contentsReady);
      assert.equal(mirror.search(keyRoom, restored.slot, 'peer', true), 'key');
      world.update(.016, keyCamera, keyRoom, false, mirror);
      assert.equal(restored.contents.visible, false);
      assert.ok(restored.contents.parent);
      assert.equal(restored.contentsReady, false);
      assert.ok(mirror.hasKey(keyRoom));
      revealKey();
      world.reset(plan, 90);
      assert.equal(sharedDisposals, 0);
    } finally {
      for (const resource of sharedKey) resource.removeEventListener('dispose', onDispose);
    }
    world.reset(plan, 90);
    world.update(.016, camera, 90);
    assert.equal(world.terminal(), null);
    assert.ok(world.doors.every(d => d.room >= 90));
    assert.ok(world.doors.every(d => !d.open));
    world.markProgress(100);
    world.update(.016, camera, 100);
    assert.ok(world.doors.every(d => d.room >= 98));
    assert.ok(world.doors.filter(d => d.correct).every(d => d.open));
  } finally {
    world.dispose();
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});
