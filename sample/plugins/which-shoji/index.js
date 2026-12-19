import * as THREE from 'three';
import { clearApproach, shortApproach } from '../night-hotel/api/index.js';
import { createWhichShoji } from '../../rooms/which-shoji/index.js';
import { CREST_LABELS, ENTRY, EXIT, ROOMS, SHOJI_AREA, SHOJI_BOUNDS, SHOJI_ORIGIN, SPAWN, roomAt } from '../../rooms/which-shoji/layout.js';
import { GARDEN } from '../../rooms/garden/layout.js';
import { RYOKAN_SITE } from '../../rooms/garden/ryokan-site.js';

const GATE = { x: GARDEN.x + RYOKAN_SITE.x, z: GARDEN.z + RYOKAN_SITE.entranceZ };
const RETURN = { x: GATE.x, z: GARDEN.z + RYOKAN_SITE.returnZ };

export default function whichShoji() {
  return {
    id: SHOJI_AREA, requires: ['portal'],
    setup(context) {
      const { scene, player, camera, hooks, t, showToast } = context;
      const portal = context.plugin('portal');
      const group = new THREE.Group();
      group.visible = false; scene.add(group);
      const world = createWhichShoji(group);
      const active = () => portal.area() === SHOJI_AREA;
      const doorReach = 1.45;
      // Check the same short, unobstructed approach used for hotel interactions.
      const canReachDoor = (position, door) => shortApproach(position, door.target, doorReach) &&
        clearApproach(position, door.target, world.colliders());
      context.register('area', SHOJI_AREA, {
        group, build: world.build, bounds: SHOJI_BOUNDS,
        colliders: world.colliders, supports: world.supports
      });
      const inward = portal.add({
        id: 'which-shoji-entrance', areas: ['garden', SHOJI_AREA], anchor: GATE,
        reach: 1.3, teleport: true, name: 'Which Shoji', verb: () => t('sample.shoji.enter'),
        canUse: () => portal.area() === 'garden', destination: () => SPAWN, facing: () => Math.PI
      });
      const leave = (id, anchor, canUse = () => true) => portal.add({
        id, areas: [SHOJI_AREA, 'garden'], anchor, reach: 1.3, teleport: true,
        name: () => t('sample.portal.garden'), verb: () => t('sample.shoji.leave'),
        canUse: () => active() && canUse(), destination: () => RETURN, facing: () => 0
      });
      const back = leave('which-shoji-back', ENTRY);
      const finish = leave('which-shoji-exit', EXIT,
        () => ROOMS.every((_, i) => world.doors.some(d => d.room === i && d.correct && d.open)));
      hooks.on('portal:enter', ({ id }) => {
        if (id === 'which-shoji-entrance') {
          world.reset();
          showToast(t('sample.shoji.guide'));
        }
        if (id === 'which-shoji-exit') showToast(t('sample.shoji.clear'));
      });
      hooks.filter('floor:surface', surface => active() ? 'wood' : surface);
      context.register('interactable', 'which-shoji-door', {
        action() {
          if (!active()) return null;
          const pos = player.group.position, room = roomAt(pos.z - SHOJI_ORIGIN.z);
          let best = null, near = doorReach;
          for (const door of world.doors) {
            if (door.room !== room || door.open) continue;
            const distance = Math.hypot(pos.x - door.target.x, pos.z - door.target.z);
            if (distance < near && canReachDoor(pos, door)) { best = door; near = distance; }
          }
          if (!best) return null;
          const door = best;
          return {
            target: door.target, name: CREST_LABELS[door.crest], verb: t('sample.shoji.open'), reach: doorReach,
            run: () => {
              if (!active() || door.open || roomAt(player.group.position.z - SHOJI_ORIGIN.z) !== door.room ||
                  !canReachDoor(player.group.position, door)) return;
              door.open = true;
              if (!door.correct) {
                door.timeout = 1.9;
                showToast(t('sample.shoji.wrong'));
              }
            }
          };
        }
      });
      hooks.on('frame', dt => { if (active()) world.update(dt, camera); });
      context.onDispose(() => {
        inward(); back(); finish();
        world.dispose();
      });
    }
  };
}
