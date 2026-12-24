import { clearApproach, shortApproach } from '../night-hotel/api/index.js';
import { isContainer, searchInteraction } from '../../rooms/which-shoji/container-contents.js';

export const SHOJI_ACTS = ['door', 'search', 'openContainer', 'break', 'charm', 'lamp', 'lantern', 'use', 'discard', 'finish'];
const REACH = 1.65;

// Decides one action of a party member. Returns null when it has no effect, or { detail } describing what happened.
//   actor: { id, position, covered }. id is 'local' for the host
//   ownDoors: false on a guest, whose door meshes may already show a result the host has not confirmed
export function judgeShojiAct(run, world, actor, { kind, room, index }, { cooperative = false, ownDoors = true } = {}) {
  const { id, position, covered } = actor;
  if (!run || run.failure || run.failureFor(id)) return null;
  const done = (changed, detail = null) => changed ? { detail } : null;
  if (kind === 'finish') return done(run.finish());
  if (!position || world.roomAt(position) !== room) return null;
  const sheltered = () => covered && Boolean(world.coveredShelterAt(room, position));
  if (kind === 'lantern') return sheltered() ? null : done(run.toggleLantern(id));
  if (kind === 'discard') return done(run.discardItem(index, id));
  if (kind === 'use') {
    const item = run.inventoryFor(id)[index];
    return item === 'lantern' && sheltered() ? null : done(run.useItem(index, () => true, id, room), item);
  }
  if (!run.canInteractRoom(room) || kind === 'door' && room !== run.next) return null;
  const targets = { door: world.doors, charm: world.charms, lamp: world.lamps }[kind] ?? world.chests;
  const target = targets.find(o => o.room === room &&
    (kind === 'door' ? o.index === index : ['charm', 'lamp'].includes(kind) || o.slot === index));
  if (!target || !shortApproach(position, target.target, REACH)) return null;
  if (kind === 'door') {
    if (ownDoors && target.open || !clearApproach(position, target.target, world.colliders())) return null;
    const result = run.select(room, index, id, cooperative);
    return done(result, result);
  }
  if (kind === 'charm') return done(run.collectCharm(room, id), 'charm');
  if (kind === 'lamp') return done(run.restoreLight(room));
  if (searchInteraction(run, target) !== kind) return null;
  if (kind === 'break') return done(run.breakPot(room, index, id));
  const result = kind === 'openContainer' ? run.openContainer(room, index, id) : run.search(room, index, id, isContainer(target));
  return done(result, result);
}
