import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { installCodeLabRoom, CODE_LAB_ROOM, CODE_LAB_ORIGIN, CODE_LAB_BOUNDS } from '../rooms/code-lab-room/index.js';
import { AI_TEST_ORIGIN } from '../rooms/ai-test-room/index.js';

test('Code Lab is isolated in a lightweight room with two-way portals', () => {
  const scene = new THREE.Scene(), rooms = new Map(), portals = [];
  const plugins = {
    portal: { add: entry => portals.push(entry) },
    'portal-gate': { create: () => new THREE.Group() }
  };
  const host = {
    plugins: { get: id => plugins[id] },
    registries: { register: (kind, id, value) => { assert.equal(kind, 'room'); rooms.set(id, value); } }
  };
  const aiTestGroup = new THREE.Group(), player = { group: new THREE.Group() };
  let installOptions;
  const result = installCodeLabRoom({
    scene, host, hooks: {}, camera: {}, invalidate() {}, t: key => key
  }, aiTestGroup, true, player, options => { installOptions = options; });

  assert.equal(result.codeLab, true);
  assert.equal(rooms.get(CODE_LAB_ROOM).group, result.group);
  assert.equal(result.group.visible, false);
  assert.deepEqual(rooms.get(CODE_LAB_ROOM).bounds, CODE_LAB_BOUNDS);
  assert.equal(rooms.get(CODE_LAB_ROOM).cameraCutaway.parts.length, 5);
  assert.ok(rooms.get(CODE_LAB_ROOM).cameraCutaway.parts.every(part =>
    part.object.isMesh && part.lower.isMesh && part.lower.visible === false
  ));
  assert.equal(installOptions.group, result.group);
  assert.notEqual(installOptions.group, aiTestGroup);
  assert.equal(installOptions.localPlayer, player);
  assert.equal(installOptions.storageKey, 'metaroom.code-lab-room');
  assert.ok(result.group.children.length < 18);
  assert.equal(aiTestGroup.children.length, 1);
  assert.deepEqual(portals.map(entry => entry.id), ['ai-test-room-to-code-lab', 'code-lab-to-ai-test-room']);
  assert.deepEqual(portals.map(entry => entry.rooms), [
    ['ai-test-room', CODE_LAB_ROOM], [CODE_LAB_ROOM, 'ai-test-room']
  ]);
  assert.deepEqual(portals[0].destination(), { x: CODE_LAB_ORIGIN.x + 22, z: CODE_LAB_ORIGIN.z - 2.5 });
  assert.deepEqual(portals[1].destination(), { x: AI_TEST_ORIGIN.x + 20, z: AI_TEST_ORIGIN.z - 2.5 });
  assert.ok(Math.hypot(
    portals[1].destination().x - portals[0].anchor.position.x,
    portals[1].destination().z - portals[0].anchor.position.z
  ) > portals[0].reach);
});
