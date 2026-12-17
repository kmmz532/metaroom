import { collectReferencedObjects, mergeScope } from '../../../src/static-batch.js';

// Merge the fixed parts of a finished room per material and stop recomputing their matrices.
// Everything reachable from the room object may move or be hidden, so it stays separate.
export function* optimizeSteps(room) {
  const { group, creature, ...parts } = room;
  const referenced = collectReferencedObjects([parts]);
  // Handles and locks only mark positions on the leaf; their geometry can join it.
  for (const door of [room.door, room.rear, room.decoy, ...room.sideDoors])
    for (const anchor of [...(door?.handles ?? []), ...(door?.locks ?? []), door?.handle]) if (anchor?.isGroup) referenced.delete(anchor);
  referenced.delete(group);
  // The creature swaps its children per encounter; model fallbacks are hidden once art arrives.
  creature.traverse((node) => referenced.add(node));
  group.traverse((node) => { if (node.userData.keepSeparate) node.traverse((part) => referenced.add(part)); });
  group.updateMatrixWorld(true);
  const scopes = [group];
  group.traverse((node) => {
    if (!referenced.has(node)) node.matrixAutoUpdate = false;
    else if (!node.isMesh && node !== creature) scopes.push(node);
  });
  for (const scope of scopes) {
    yield;
    mergeScope(scope, referenced);
  }
}
export function optimizeRoom(room) {
  runFor(optimizeSteps(room), Infinity);
  return room;
}

// Advance a generator for a few milliseconds; returns true when it has finished.
export function runFor(steps, budget, onDone) {
  const end = performance.now() + budget;
  do {
    const { done, value } = steps.next();
    if (done) { onDone?.(value); return true; }
  } while (performance.now() < end);
  return false;
}
