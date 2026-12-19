import * as THREE from 'three';
import { clearApproach, shortApproach, createCheckpointStore } from '../night-hotel/api/index.js';
import { createSurfaceView } from 'metaroom/ui/surface-view.js';
import { reducedMotion } from 'metaroom/reduced-motion.js';
import { createShojiRun } from './game.js';
import './style.css';
import { createWhichShoji } from '../../rooms/which-shoji/index.js';
import { chapterAt, CREST_LABELS, CHECKPOINTS, ENTRY, EXIT, ROOM_COUNT, SHOJI_AREA, SHOJI_BOUNDS, SHOJI_ORIGIN, SPAWN, roomAt, roomNumber, roomSpawn, surfaceAt } from '../../rooms/which-shoji/layout.js';
import { GARDEN } from '../../rooms/garden/layout.js';
import { RYOKAN_SITE } from '../../rooms/garden/ryokan-site.js';

const GATE = { x: GARDEN.x + RYOKAN_SITE.x, z: GARDEN.z + RYOKAN_SITE.entranceZ };
const RETURN = { x: GATE.x, z: GARDEN.z + RYOKAN_SITE.returnZ };
const checkpoints = createCheckpointStore('metaroom.which-shoji.checkpoints.v1', CHECKPOINTS);
const seed = () => crypto.getRandomValues(new Uint32Array(1))[0];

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
      let run = null, lastSaved = -1;
      const progress = document.createElement('div');
      progress.className = 'which-shoji-progress'; progress.hidden = true;
      const progressNumber = document.createElement('div');
      const progressRule = document.createElement('div'); progressRule.className = 'which-shoji-progress-rule';
      progress.append(progressNumber, progressRule);
      document.body.append(progress);
      const ledger = createSurfaceView({ camera, modal: context.app.modal, hooks, id: 'which-shoji-ledger',
        label: t('sample.shoji.ledger'), closeLabel: t('metaroom.dialog.close'), className: 'which-shoji-ledger' });
      const currentRoom = () => roomAt(player.group.position.z - SHOJI_ORIGIN.z);
      function startRun(value, start = 0) {
        run = createShojiRun(value, start); lastSaved = -1;
        world.reset(run.plan, start);
      }
      function resume(room, value) {
        if (!active() || currentRoom() !== 0 || !CHECKPOINTS.includes(room)) return;
        ledger.close({ instant: true }); startRun(value, room - 1);
        const position = roomSpawn(room - 1);
        player.group.position.set(position.x, 0, position.z);
        player.group.rotation.y = Math.PI; player.view.setYaw(Math.PI); player.view.setPitch(0);
        player.sitting.reset(); player.movement.resetPosture();
        showToast(t('sample.shoji.resumed', { room: roomNumber(room - 1) }));
      }
      function openLedger() {
        const terminal = world.terminal();
        if (!active() || currentRoom() !== 0 || !terminal || !shortApproach(player.group.position, terminal.target, 1.4)) return;
        const body = document.createElement('div'); body.className = 'which-shoji-ledger-content';
        const title = document.createElement('h2'); title.textContent = t('sample.shoji.ledger'); body.append(title);
        const hint = document.createElement('p'); hint.textContent = t('sample.shoji.guide'); body.append(hint);
        const heading = document.createElement('h3'); heading.textContent = t('sample.shoji.checkpoints'); body.append(heading);
        const grid = document.createElement('div'); grid.className = 'which-shoji-ledger-slots'; body.append(grid);
        let saves = {};
        try { saves = checkpoints.load(window.localStorage); } catch { /* Storage may be unavailable. */ }
        for (const room of CHECKPOINTS) {
          const button = document.createElement('button'); button.type = 'button'; button.className = 'btn';
          button.textContent = roomNumber(room - 1); button.disabled = saves[room] === undefined;
          button.addEventListener('click', () => resume(room, saves[room])); grid.append(button);
        }
        ledger.open({ object: terminal.object, center: [0, 0, 0], size: terminal.size }, body);
      }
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
        () => Boolean(run?.ready));
      hooks.on('portal:enter', ({ id }) => {
        if (id === 'which-shoji-entrance') {
          startRun(seed());
          showToast(t('sample.shoji.guide'));
        }
        if (id === 'which-shoji-exit' && run?.finish()) showToast(t('sample.shoji.clear', { mistakes: run.mistakes }));
        if (id === 'which-shoji-back') run = null;
      });
      hooks.filter('floor:surface', (surface, { x, y, z }) => active() ? surfaceAt(x - SHOJI_ORIGIN.x, y, z - SHOJI_ORIGIN.z) : surface);
      context.menu.add('tools', () => [{ label: t('sample.shoji.leave'), icon: 'door-open', order: 35, visible: active, run: () => {
        if (!active() || portal.isUsing()) return;
        ledger.close({ instant: true }); run = null;
        portal.setArea('garden'); player.group.position.set(RETURN.x, 0, RETURN.z);
        player.group.rotation.y = 0; player.view.setYaw(0); player.view.setPitch(0);
        player.sitting.reset(); player.movement.resetPosture();
      } }]);
      context.register('interactable', 'which-shoji-ledger', {
        action() {
          const terminal = world.terminal();
          if (!active() || currentRoom() !== 0 || !terminal || !shortApproach(player.group.position, terminal.target, 1.4)) return null;
          return { target: terminal.target, name: t('sample.shoji.ledger'), verb: t('sample.shoji.read'), reach: 1.4, dialog: true, run: openLedger };
        }
      });
      context.register('interactable', 'which-shoji-door', {
        action() {
          if (!active() || !run) return null;
          const pos = player.group.position, room = currentRoom();
          if (run.next !== room) return null;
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
              if (!active() || !run || door.open || currentRoom() !== door.room ||
                  !world.doors.includes(door) || !canReachDoor(player.group.position, door)) return;
              const result = run.select(door.room, door.index);
              if (!result) return;
              door.open = true;
              if (result === 'wrong') {
                door.timeout = chapterAt(door.room).wrongSeconds;
                showToast(t('sample.shoji.wrong'));
              } else world.markProgress(run.next);
            }
          };
        }
      });
      hooks.on('frame', dt => {
        const playing = active() && Boolean(run);
        progress.hidden = !playing;
        if (!playing) { if (ledger.active()) ledger.close({ instant: true }); return; }
        const room = currentRoom();
        world.update(dt, camera, room, reducedMotion.matches);
        const label = roomNumber(Math.min(room, ROOM_COUNT - 1)) + ' / ' + ROOM_COUNT;
        if (progressNumber.textContent !== label) progressNumber.textContent = label;
        const plan = run.plan[room];
        const detail = plan ? t('sample.shoji.chapter.' + chapterAt(room).id) + ' · ' + t('sample.shoji.rule.' + plan.rule)
          : t('sample.shoji.exit');
        if (progressRule.textContent !== detail) progressRule.textContent = detail;
        if (room !== lastSaved && room <= run.next && CHECKPOINTS.includes(room + 1)) {
          lastSaved = room;
          try { if (checkpoints.save(window.localStorage, room + 1, run.seed)) showToast(t('sample.shoji.saved')); } catch { /* Storage may be unavailable. */ }
        }
      });
      context.onDispose(() => {
        inward(); back(); finish();
        ledger.dispose(); progress.remove(); world.dispose();
      });
    }
  };
}
