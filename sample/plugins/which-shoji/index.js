import * as THREE from 'three';
import { clearApproach, shortApproach, createCheckpointStore, failureFrame } from '../night-hotel/api/index.js';
import { createSurfaceView } from 'metaroom/ui/surface-view.js';
import { reducedMotion } from 'metaroom/reduced-motion.js';
import { createShojiRun } from './game.js';
import { createShojiSound } from './sound.js';
import './style.css';
import { createWhichShoji } from '../../rooms/which-shoji/index.js';
import { chapterAt, CREST_LABELS, CHECKPOINTS, ENTRY, EXIT, ROOM_COUNT, ROOM_DEPTH, roomCentre, SHOJI_AREA, SHOJI_BOUNDS, SHOJI_ORIGIN, SPAWN, roomAt, roomNumber, roomSpawn, surfaceAt } from '../../rooms/which-shoji/layout.js';
import { GARDEN } from '../../rooms/garden/layout.js';
import { RYOKAN_SITE } from '../../rooms/garden/ryokan-site.js';

const GATE = { x: GARDEN.x + RYOKAN_SITE.x, z: GARDEN.z + RYOKAN_SITE.entranceZ };
const RETURN = { x: GATE.x, z: GARDEN.z + RYOKAN_SITE.returnZ };
const checkpoints = createCheckpointStore('metaroom.which-shoji.checkpoints.v1', CHECKPOINTS);
const seed = () => crypto.getRandomValues(new Uint32Array(1))[0];

export default function whichShoji() {
  return {
    id: SHOJI_AREA, requires: ['portal', 'audio'],
    setup(context) {
      const { scene, player, camera, hooks, t, showToast } = context;
      const portal = context.plugin('portal');
      const playSound = createShojiSound(context.plugin('audio'));
      const group = new THREE.Group();
      group.visible = false; scene.add(group);
      const world = createWhichShoji(group);
      const active = () => portal.area() === SHOJI_AREA;
      let run = null, lastSaved = -1, previousPosition = null, lastCue = '', failureClock = 0, resultShown = false;
      const curtain = document.createElement('div'); curtain.className = 'which-shoji-failure'; curtain.hidden = true;
      const failureTitle = document.createElement('strong'); failureTitle.textContent = t('sample.shoji.failed');
      curtain.append(failureTitle); document.body.append(curtain);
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
        run = createShojiRun(value, start); lastSaved = -1; previousPosition = null; lastCue = ''; failureClock = 0; resultShown = false;
        curtain.hidden = true;
        world.reset(run.plan, start);
      }
      function placePlayer(index) {
        const position = roomSpawn(index);
        player.group.position.set(position.x, 0, position.z);
        player.group.rotation.y = Math.PI; player.view.setYaw(Math.PI); player.view.setPitch(0);
        player.sitting.reset(); player.movement.resetPosture();
        previousPosition = null;
      }
      function retry() {
        if (!active() || !run?.failure) return;
        const { seed, checkpoint } = run;
        context.dialog.closeDialog(); startRun(seed, checkpoint); placePlayer(checkpoint);
        showToast(t('sample.shoji.resumed', { room: roomNumber(checkpoint) }));
      }
      function leaveNow() {
        if (!active() || portal.isUsing()) return;
        if (context.dialog.isDialogOpen('which-shoji-result')) context.dialog.closeDialog();
        ledger.close({ instant: true }); run = null; curtain.hidden = true;
        portal.setArea('garden'); player.group.position.set(RETURN.x, 0, RETURN.z);
        player.group.rotation.y = 0; player.view.setYaw(0); player.view.setPitch(0);
        player.sitting.reset(); player.movement.resetPosture();
      }
      function openResult() {
        if (!run || (!run.failure && !run.complete)) return false;
        const body = document.createElement('div'); body.className = 'which-shoji-result';
        const summary = document.createElement('p');
        summary.textContent = run.failure ? roomNumber(run.failure.room) + ' · ' + t('sample.shoji.cause.' + run.failure.reason) : t('sample.shoji.clear', { mistakes: run.mistakes });
        body.append(summary);
        for (const [label, value] of [['rooms', run.next - run.start], ['keys', run.keys], ['survived', run.survived], ['time', Math.floor(run.elapsed)]]) {
          const line = document.createElement('div'); line.textContent = t('sample.shoji.result.' + label) + ': ' + value; body.append(line);
        }
        if (run.failure && active()) {
          const actions = document.createElement('div'); actions.className = 'which-shoji-result-actions'; body.append(actions);
          for (const [label, action] of [[t('sample.shoji.retry', { room: roomNumber(run.checkpoint) }), retry], [t('sample.shoji.leave'), leaveNow]]) {
            const button = document.createElement('button'); button.className = 'btn'; button.type = 'button'; button.textContent = label;
            button.addEventListener('click', action); actions.append(button);
          }
        }
        return Boolean(context.dialog.openDialog('which-shoji-result', t(run.failure ? 'sample.shoji.failed' : 'sample.shoji.cleared'), body));
      }
      function resume(room, value) {
        if (!active() || currentRoom() !== 0 || !CHECKPOINTS.includes(room)) return;
        ledger.close({ instant: true }); startRun(value, room - 1);
        placePlayer(room - 1);
        showToast(t('sample.shoji.resumed', { room: roomNumber(room - 1) }));
      }
      function openLedger() {
        const terminal = world.terminal();
        if (!active() || run?.failure || currentRoom() !== 0 || !terminal || !shortApproach(player.group.position, terminal.target, 1.4)) return;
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
        if (id === 'which-shoji-exit' && run?.finish()) openResult();
        if (id === 'which-shoji-back') run = null;
      });
      hooks.filter('floor:surface', (surface, { x, y, z }) => active() ? surfaceAt(x - SHOJI_ORIGIN.x, y, z - SHOJI_ORIGIN.z) : surface);
      context.menu.add('tools', () => [
        { label: t('sample.shoji.leave'), icon: 'door-open', order: 35, visible: active, run: leaveNow },
        { label: t('sample.shoji.result.open'), icon: 'file-text', order: 36, visible: () => active() && Boolean(run?.failure), run: openResult }
      ]);
      hooks.filter('input:move', move => active() && run?.failure ? { forward: 0, right: 0 } : move);
      hooks.filter('player:speed', speed => active() && run?.encounter?.phase === 'chase' ? Math.max(speed, 3.4) : speed);
      for (const name of ['player:posture', 'player:sit', 'player:lie-down', 'player:swing']) hooks.guard(name, () => !active() || !run?.failure);
      const reachable = (target, reach = 1.25) => shortApproach(player.group.position, target, reach) &&
        clearApproach(player.group.position, target, world.colliders());
      context.register('interactable', 'which-shoji-chest', {
        action() {
          const room = currentRoom();
          if (!active() || !run || run.failure || run.encounter || run.next !== room || run.hasKey(room)) return null;
          const chest = world.chests.filter(c => c.room === room && !run.searched(room, c.slot) && reachable(c.target))
            .sort((a, b) => Math.hypot(a.target.x - player.group.position.x, a.target.z - player.group.position.z) - Math.hypot(b.target.x - player.group.position.x, b.target.z - player.group.position.z))[0];
          if (!chest) return null;
          return { target: chest.target, name: t('sample.shoji.chest'), verb: t('sample.shoji.search'), reach: 1.25, run: () => {
            if (!active() || !run || currentRoom() !== room || !world.chests.includes(chest) || !reachable(chest.target)) return;
            const result = run.search(room, chest.slot);
            if (result) { playSound(result); showToast(t('sample.shoji.' + (result === 'key' ? 'keyFound' : 'empty'))); }
          } };
        }
      });
      context.register('interactable', 'which-shoji-shelter', {
        action() {
          const room = currentRoom();
          if (!active() || !run || run.failure || world.isHidden(room, player.group.position)) return null;
          const shelter = world.shelters.find(s => s.room === room && reachable(s.target));
          if (!shelter) return null;
          return { target: shelter.target, name: t('sample.shoji.screen'), verb: t('sample.shoji.hide'), reach: 1.25, run: () => {
            if (!active() || !run || run.failure || currentRoom() !== room || !world.shelters.includes(shelter) || !reachable(shelter.target)) return;
            player.sitting.reset(); player.movement.resetPosture();
            player.group.position.set(shelter.position.x, 0, shelter.position.z);
          } };
        }
      });
      context.register('interactable', 'which-shoji-ledger', {
        action() {
          const terminal = world.terminal();
          if (!active() || run?.failure || currentRoom() !== 0 || !terminal || !shortApproach(player.group.position, terminal.target, 1.4)) return null;
          return { target: terminal.target, name: t('sample.shoji.ledger'), verb: t('sample.shoji.read'), reach: 1.4, dialog: true, run: openLedger };
        }
      });
      context.register('interactable', 'which-shoji-door', {
        action() {
          if (!active() || !run || run.failure) return null;
          const pos = player.group.position, room = currentRoom();
          if (!run.canOpen(room)) return null;
          let best = null, near = doorReach;
          for (const door of world.doors) {
            if (door.room !== room || door.open) continue;
            const distance = Math.hypot(pos.x - door.target.x, pos.z - door.target.z);
            if (distance < near && canReachDoor(pos, door)) { best = door; near = distance; }
          }
          if (!best) return null;
          const door = best;
          return {
            target: door.target, name: run.plan[room].mode === 'puzzle' ? CREST_LABELS[door.crest] : door.correct ?
              (room === ROOM_COUNT - 1 ? t('sample.shoji.exit') : roomNumber(room + 1)) : t('sample.shoji.emptyRoom'), verb: t('sample.shoji.open'), reach: doorReach,
            run: () => {
              if (!active() || !run || door.open || currentRoom() !== door.room ||
                  !world.doors.includes(door) || !canReachDoor(player.group.position, door)) return;
              const result = run.select(door.room, door.index);
              if (!result) return;
              if (result === 'locked') { showToast(t('sample.shoji.locked')); return; }
              door.open = true;
              if (result === 'wrong') {
                door.timeout = chapterAt(door.room).wrongSeconds;
                playSound('warning'); showToast(t('sample.shoji.wrong'));
              } else world.markProgress(run.next);
            }
          };
        }
      });
      hooks.on('frame', dt => {
        const playing = active() && Boolean(run);
        progress.hidden = !playing;
        if (!playing) { curtain.hidden = true; if (ledger.active()) ledger.close({ instant: true }); return; }
        const room = currentRoom(), pos = player.group.position;
        const speed = previousPosition ? Math.hypot(pos.x - previousPosition.x, pos.y - previousPosition.y, pos.z - previousPosition.z) / Math.max(.001, dt) : 0;
        previousPosition = { x: pos.x, y: pos.y, z: pos.z };
        const hidden = world.isHidden(room, pos);
        const step = Math.min(.1, Math.max(0, dt));
        run.tick(step, { room, speed, hidden, progress: (roomCentre(room) + ROOM_DEPTH / 2 - (pos.z - SHOJI_ORIGIN.z)) / ROOM_DEPTH });
        world.update(dt, camera, room, reducedMotion.matches, run);
        const e = run.encounter;
        const cue = e ? e.room + ':' + e.phase + ':' + e.pass : '';
        if (cue !== lastCue) {
          if (e) playSound(e.kind === 'listener' ? 'listener' : 'warning', .7);
          lastCue = cue;
        }
        if (run.failure) {
          if (!failureClock) playSound('failure', .8);
          failureClock += step;
          const frame = failureFrame(failureClock, reducedMotion.matches);
          curtain.hidden = false; curtain.style.opacity = String(frame.ready ? .28 : frame.darkness);
          failureTitle.style.opacity = String(frame.title);
          if (frame.ready && !resultShown) resultShown = openResult();
        }
        const label = roomNumber(Math.min(room, ROOM_COUNT - 1)) + ' / ' + ROOM_COUNT;
        if (progressNumber.textContent !== label) progressNumber.textContent = label;
        const plan = run.plan[room];
        const objective = !plan ? t('sample.shoji.exit') : plan.mode === 'puzzle' ? t('sample.shoji.rule.' + plan.rule) :
          plan.mode === 'key' && !run.hasKey(room) ? t('sample.shoji.objective.key') : t('sample.shoji.objective.passage');
        const detail = run.failure ? t('sample.shoji.failed') : e ?
          t('sample.shoji.encounter.' + e.kind + '.' + e.phase, { time: Math.ceil(e.duration - e.time) }) :
          (plan ? t('sample.shoji.chapter.' + chapterAt(room).id) + ' · ' : '') + objective;
        progress.classList.toggle('danger', Boolean(e || run.failure));
        if (progressRule.textContent !== detail) progressRule.textContent = detail;
        if (!run.failure && room !== lastSaved && room <= run.next && CHECKPOINTS.includes(room + 1)) {
          lastSaved = room;
          try { if (checkpoints.save(window.localStorage, room + 1, run.seed)) showToast(t('sample.shoji.saved')); } catch { /* Storage may be unavailable. */ }
        }
      });
      context.onDispose(() => {
        inward(); back(); finish();
        ledger.dispose(); progress.remove(); curtain.remove(); world.dispose();
      });
    }
  };
}
