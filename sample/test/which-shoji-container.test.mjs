import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { updateContainerContents, searchInteraction, searchNode } from '../rooms/which-shoji/container-contents.js';
import { createShojiRun } from '../plugins/which-shoji/game.js';

test('each furniture interior fits the five real item models and retains their pickup anchors', () => {
  const cases = [
    { kind: 'chest', base: .071, width: .40, depth: .34, height: .19 },
    { kind: 'basket', base: .071, width: .27, depth: .27, height: .18 },
    { kind: 'jar', base: .066, width: .18, depth: .18, height: .20 },
    { kind: 'stand', base: .49 - .023, width: .25, depth: .20, height: .14 }
  ];
  for (const spec of cases) for (const item of ['key','charm','herb','talisman','lantern']) {
    const parent = new THREE.Group();
    const lid = new THREE.Group();
    parent.add(lid);
    lid.position.set(1.5, .5, 2);
    const chest = { kind: spec.kind, lid, z: 2, slot: 2 };
    updateContainerContents(chest, null, 0);
    assert.equal(chest.contents, undefined);
    updateContainerContents(chest, item, .3);
    assert.equal(chest.contents.visible, false);
    assert.equal(chest.contentsReady, false);
    updateContainerContents(chest, item, 1);
    assert.ok(chest.contents.visible && chest.contentsReady);
    const bounds = new THREE.Box3().setFromObject(chest.contents), size = bounds.getSize(new THREE.Vector3());
    assert.ok(Math.abs(bounds.min.y - spec.base - .002) < .001, spec.kind + ':' + item);
    assert.ok(size.x <= spec.width + .001 && size.z <= spec.depth + .001 && size.y <= spec.height + .001);
    const anchor = searchNode(chest, 'search'), position = anchor.getWorldPosition(new THREE.Vector3());
    updateContainerContents(chest, null, 1);
    assert.equal(chest.contents.visible, false);
    assert.equal(chest.contentsReady, false);
    assert.ok(anchor.parent);
    assert.equal(anchor.getWorldPosition(new THREE.Vector3()).distanceTo(position), 0);
  }
});

test('the interaction policy disallows pickup while opening, after collection, or before smashing', () => {
  const run = createShojiRun(42, 2);
  const slot = run.plan[2].keySlot;
  const chest = { room: 2, slot, kind: 'basket' };
  assert.equal(searchInteraction(run, chest), 'openContainer');
  assert.equal(run.openContainer(2, slot), 'opened');
  assert.equal(searchInteraction(run, chest), null);
  chest.contentsReady = true;
  assert.equal(searchInteraction(run, chest), 'search');
  assert.ok(run.search(2, slot, 'local', true));
  assert.equal(searchInteraction(run, chest), null);
  const potRun = createShojiRun(42, 2);
  const pot = { room: 2, slot, kind: 'breakablePot' };
  assert.equal(searchInteraction(potRun, pot), 'break');
  assert.equal(potRun.breakPot(2, slot), true);
  assert.equal(searchInteraction(potRun, pot), null);
  pot.potReady = true;
  assert.equal(searchInteraction(potRun, pot), 'search');
});
