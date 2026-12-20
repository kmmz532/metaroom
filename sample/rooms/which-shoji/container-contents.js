import * as THREE from 'three';
import { restModel } from '../night-hotel/items.js';
import { SHOJI_ITEMS } from './items.js';

export const isContainer = chest => chest.kind !== 'surface' && chest.kind !== 'breakablePot';

// A single action policy is used by the local player, the host and the AI.
// A visible opened box is not pickup-ready until its lid has finished moving.
export function searchInteraction(run, chest) {
  const { room, slot } = chest;
  if (run.searched(room, slot)) return null;
  if (chest.kind === 'breakablePot') return !run.potBroken(room, slot) ? 'break' : chest.potReady ? 'search' : null;
  if (!isContainer(chest)) return 'search';
  if (!run.containerOpened(room, slot)) return 'openContainer';
  return chest.contentsReady ? 'search' : null;
}

// Fit each actual model inside the furniture, never protruding through a rim
// or hovering in midair. The base is the physical inside bottom (or tabletop).
const dimensions = {
  chest: { base: .071, width: .40, depth: .34, height: .19 },
  basket: { base: .071, width: .27, depth: .27, height: .18 },
  jar: { base: .066, width: .18, depth: .18, height: .20 },
  stand: { width: .25, depth: .20, height: .14 }
};

export function updateContainerContents(chest, kind, progress) {
  if (!kind || kind === 'empty') {
    // Keep the invisible attachment until the room is released: the pickup
    // IK still tracks this node during its follow-through. Room teardown
    // disposes its resources and preserves shared item templates.
    if (chest.contents) chest.contents.visible = false;
    chest.contentsReady = false;
    return;
  }
  if (!chest.contents) {
    const factory = SHOJI_ITEMS.find(([id]) => id === kind)?.[1];
    if (!factory) return;
    const model = factory(), spec = dimensions[chest.kind ?? 'chest'];
    // Keys already lie flat in their shared model. Paper and fabric items lie
    // on their broad side; lanterns remain upright.
    if (!['key', 'lantern', 'glowstick'].includes(kind)) model.rotation.x = -Math.PI / 2;
    model.rotation.y = .22 * (chest.slot - 1);
    const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
    model.scale.setScalar(Math.min(.95, spec.width / Math.max(.001, size.x), spec.depth / Math.max(.001, size.z), spec.height / Math.max(.001, size.y)));
    restModel(model);
    const group = new THREE.Group();
    group.position.set(chest.lid.position.x, chest.kind === 'stand' ? (chest.baseY ?? .49) - .023 : spec.base, chest.z);
    group.add(model); chest.lid.parent.add(group);
    chest.contents = group;
  }
  chest.contents.visible = progress >= .64;
  chest.contentsReady = progress >= .99;
}

export function searchNode(chest, action) {
  if (action === 'search') return chest.contents ?? chest.loose ?? chest.pot?.drop ?? chest.lid;
  return chest.lid;
}
