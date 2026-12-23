import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { visitShojiReception } from '../plugins/which-shoji/entry.js';
import { createShojiRun } from '../plugins/which-shoji/game.js';
import { createShojiSpatialMap } from '../rooms/which-shoji/spatial.js';
import { SHOJI_ROOM } from '../rooms/which-shoji/layout.js';

test('location menu starts a fresh reception and places the player within room 001 from every room', () => {
  for (const from of ['room', 'garden', 'ai-test-room', 'night-hotel', 'fambia-factory']) {
    let room = from, run, map, placed = 0, cancelled = 0;
    const player = { group: new THREE.Group(), movement: { jump: { active: false }, isProne: () => false },
      sitState: { active: false }, interaction: { cancelApproach: () => cancelled++ } };
    player.group.position.set(100, 0, 100);
    const portal = { room: () => room, isUsing: () => false, setRoom: next => { room = next; } };
    const visit = () => visitShojiReception({ portal, player, enterReception() {
      assert.equal(room, SHOJI_ROOM);
      run = createShojiRun(23);
      map = createShojiSpatialMap(run.plan);
    }, placeReception() {
      assert.ok(run);
      const { x, z } = map.spawn(0);
      player.group.position.set(x, 0, z);
      placed++;
    } });
    assert.ok(visit());
    assert.equal(map.locate(player.group.position), 0);
    assert.equal(run.next, 0);
    assert.equal(cancelled, 1);
    assert.ok(visit());
    assert.equal(placed, 1, 'visiting the current room does not restart the game');
  }
});

test('menu entry cannot interrupt a portal or relocate a seated, jumping or prone visitor', () => {
  for (const reason of ['portal', 'seated', 'jump', 'prone', 'height']) {
    const player = { group: new THREE.Group(), movement: { jump: { active: reason === 'jump' }, isProne: () => reason === 'prone' },
      sitState: { active: reason === 'seated' } };
    player.group.position.y = Number(reason === 'height');
    const unexpected = () => assert.fail('blocked entry must not change the session');
    assert.equal(visitShojiReception({ portal: { room: () => 'garden', isUsing: () => reason === 'portal', setRoom: unexpected },
      player, enterReception: unexpected, placeReception: unexpected }), false);
  }
});
