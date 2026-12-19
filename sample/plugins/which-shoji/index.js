import * as THREE from 'three';
import { clearApproach, shortApproach, createCheckpointStore, failureFrame, renderFailureFrame, createHorrorInstruction, createStamina, createStageActor, createSpectatorView, createFearExpression, fearLevel, fearPose, anxiousGaze, playExhaustion, HORROR_DIFFICULTIES } from '../night-hotel/api/index.js';
import { createSurfaceView } from 'metaroom/ui/surface-view.js';
import { reducedMotion } from 'metaroom/reduced-motion.js';
import { createShojiRun, shojiCheckpoints } from './game.js';
import { createHotelSound } from '../night-hotel/sound.js';
import { createHotelTouchUi } from '../night-hotel/touch-ui.js';
import '../night-hotel/style.css';
import './style.css';
import { createWhichShoji } from '../../rooms/which-shoji/index.js';
import { chapterAt, CREST_LABELS, kanjiNumber, daijiNumber, ENTRY, EXIT, ROOM_COUNT, ROOM_DEPTH, roomCentre, SHOJI_AREA, SHOJI_BOUNDS, SHOJI_ORIGIN, SPAWN, roomAt, roomKanji, roomNumber, roomSpawn, surfaceAt } from '../../rooms/which-shoji/layout.js';
import { GARDEN } from '../../rooms/garden/layout.js';
import { RYOKAN_SITE } from '../../rooms/garden/ryokan-site.js';

const GATE = { x: GARDEN.x + RYOKAN_SITE.x, z: GARDEN.z + RYOKAN_SITE.entranceZ };
const RETURN = { x: GATE.x, z: GARDEN.z + RYOKAN_SITE.returnZ };
const checkpointsFor = difficulty => createCheckpointStore('metaroom.which-shoji.checkpoints.v1' + (difficulty === 'hard' ? '.hard' : ''), shojiCheckpoints(difficulty));
const seed = () => crypto.getRandomValues(new Uint32Array(1))[0];

export default function whichShoji() {
  return {
    id: SHOJI_AREA, requires: ['portal', 'audio', 'multiplayer'], optional: ['ai-companion'],
    setup(context) {
      const { scene, player, camera, hooks, t, showToast } = context;
      const portal = context.plugin('portal');
      const mp = context.plugin('multiplayer');
      const authority = () => !disconnectedGuest && (!mp.selfId() || mp.isHost());
      const inventoryId = () => authority() ? 'local' : mp.selfId();
      const send = (kind, data) => hooks.emit('multiplayer:send', `which-shoji:${kind}`, data);
      let syncClock = 0, serial = 0, receivedSerial = -1, lastHost = null, silence = 0;
      let disconnectedGuest = false;
      const sound = createHotelSound(context.plugin('audio'));
      const playSound = (kind, gain) => sound.play(({ key: 'pickup', empty: 'door-impact', listener: 'distant-creak-2', failure: 'fail', warning: 'warning' })[kind] || kind, gain);
      const group = new THREE.Group();
      group.visible = false; scene.add(group);
      const world = createWhichShoji(group);
      const stamina = createStamina();
      const stage = createStageActor(player);
      const spectator = createSpectatorView(player);
      const fearExpression = createFearExpression();
      const active = () => portal.area() === SHOJI_AREA;
      let run = null, difficulty = 'classic', lastSaved = -1, previousPosition = null, lastCue = '', failureClock = 0, resultShown = false, lastWards = 0;
      const curtain = document.createElement('div'); curtain.className = 'night-hotel-failure'; curtain.hidden = true;
      const failureTitle = document.createElement('span'); failureTitle.textContent = t('sample.shoji.failed');
      curtain.append(failureTitle); curtain.setAttribute('aria-hidden', 'true');
      const progress = document.createElement('div');
      progress.className = 'night-hotel-panel which-shoji-room-panel'; progress.hidden = true;
      const progressNumber = document.createElement('div');
      const roomRuby = (label, reading) => {
        const ruby = document.createElement('ruby');
        const rt = document.createElement('rt'); rt.textContent = reading;
        ruby.append(label, rt); return ruby;
      };
      const objectivePanel = document.createElement('div'); objectivePanel.className = 'night-hotel-objective';
      const progressRule = document.createElement('p'); objectivePanel.append(progressRule);
      const guide = document.createElement('div'); guide.className = 'night-hotel-guide'; guide.hidden = true;
      const guideText = document.createElement('p'); guideText.setAttribute('aria-live', 'polite'); guide.append(guideText);
      const instruction = createHorrorInstruction(progressRule, guide);
      const progressTitle = document.createElement('div'); progressTitle.className = 'which-shoji-progress-title';
      const progressItems = document.createElement('div'); progressItems.className = 'night-hotel-inventory';
      const slots = Array.from({ length: 5 }, () => {
        const slot = document.createElement('button'); slot.type = 'button'; slot.disabled = true;
        const label = document.createElement('span'); slot.append(label); progressItems.append(slot);
        const discard = () => {
          if (!active() || !run || localFailure()) return;
          const index = slots.findIndex(entry => entry.slot === slot) - Number(run.hasKey(currentRoom()) && run.next === currentRoom());
          if (!requestAction('discard', currentRoom(), index)) run.discardItem(index);
        };
        slot.addEventListener('click', () => {
          if (!active() || !run) return;
          const index = slots.findIndex(entry => entry.slot === slot) - Number(run.hasKey(currentRoom()) && run.next === currentRoom());
          if (!authority()) { requestAction('use', currentRoom(), index); return; }
          if (run.useItem(index, amount => stamina.recover(amount))) sound.play('pickup', .5);
        });
        slot.addEventListener('contextmenu', event => { event.preventDefault(); if (event.pointerType !== 'touch') discard(); });
        let hold = null;
        const cancelHold = () => { if (hold !== null) clearTimeout(hold); hold = null; };
        slot.addEventListener('pointerdown', event => {
          if (event.pointerType !== 'touch') return;
          cancelHold(); hold = setTimeout(() => { hold = null; discard(); }, 700);
        });
        for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) slot.addEventListener(type, cancelHold);
        context.onDispose(cancelHold);
        return { slot, label };
      });
      const staminaMeter = document.createElement('progress'); staminaMeter.className = 'which-shoji-stamina'; staminaMeter.max = 100;
      staminaMeter.setAttribute('aria-label', t('sample.shoji.stamina'));
      progress.append(progressTitle, progressNumber, staminaMeter);
      const gameHud = document.createElement('section');
      gameHud.className = 'night-hotel-hud which-shoji-hud'; gameHud.hidden = true;
      const vignette = document.createElement('div'); vignette.className = 'night-hotel-vignette';
      gameHud.append(vignette, curtain, progress, objectivePanel, guide, progressItems); document.body.append(gameHud);
      const touchUi = createHotelTouchUi({ hud: gameHud, app: context.app, hooks, player, t });
      let touchActive = false;
      const ledger = createSurfaceView({ camera, modal: context.app.modal, hooks, id: 'which-shoji-ledger',
        label: t('sample.shoji.ledger'), closeLabel: t('metaroom.dialog.close'), className: 'which-shoji-ledger' });
      const currentRoom = () => roomAt(player.group.position.z - SHOJI_ORIGIN.z);
      function startRun(value, start = 0, mode = difficulty) {
        difficulty = mode; stamina.reset(); lastWards = 0;
        run = createShojiRun(value, start, difficulty); lastSaved = -1; previousPosition = null; lastCue = ''; failureClock = 0; resultShown = false;
        curtain.hidden = true;
        world.reset(run.plan, start);
      }
      function placePlayer(index) {
        stage.place(roomSpawn(index));
        previousPosition = null;
      }
      function retry() {
        if (!active() || !localFailure() || !authority()) return;
        const { seed, checkpoint, difficulty: mode } = run;
        context.dialog.closeDialog(); startRun(seed, checkpoint, mode); placePlayer(checkpoint);
        showToast(t('sample.shoji.resumed', { room: roomKanji(checkpoint) }));
      }
      function leaveNow() {
        if (!active() || portal.isUsing()) return;
        if (context.dialog.isDialogOpen('which-shoji-result')) context.dialog.closeDialog();
        ledger.close({ instant: true }); run = null; curtain.hidden = true;
        portal.setArea('garden'); stage.place(RETURN, 0);
      }
      function openResult() {
        if (!run || (!localFailure() && !run.complete)) return false;
        const body = document.createElement('div'); body.className = 'which-shoji-result';
        const summary = document.createElement('p');
        summary.textContent = localFailure() ? roomKanji(localFailure().room) + ' · ' + t('sample.shoji.cause.' + localFailure().reason) : t('sample.shoji.clear', { mistakes: run.mistakes });
        body.append(summary);
        const mode = document.createElement('p'); mode.textContent = t('sample.shoji.difficulty.' + run.difficulty); body.append(mode);
        for (const [label, value] of [['rooms', run.next - run.start], ['keys', run.keys], ['survived', run.survived], ['wards', run.wards], ['time', Math.floor(run.elapsed)]]) {
          const line = document.createElement('div'); line.textContent = t('sample.shoji.result.' + label) + ': ' + value; body.append(line);
        }
        if (localFailure() && active() && (!mp.selfId() || run.failure)) {
          const actions = document.createElement('div'); actions.className = 'which-shoji-result-actions'; body.append(actions);
          for (const [label, action] of [[t('sample.shoji.retry', { room: roomKanji(run.checkpoint) }), retry], [t('sample.shoji.leave'), leaveNow]]) {
            const button = document.createElement('button'); button.className = 'btn'; button.type = 'button'; button.textContent = label;
            button.addEventListener('click', action); actions.append(button);
          }
        }
        return Boolean(context.dialog.openDialog('which-shoji-result', t(localFailure() ? 'sample.shoji.failed' : 'sample.shoji.cleared'), body));
      }
      function resume(room, value) {
        if (!active() || currentRoom() !== 0 || run?.next !== 0 || !shojiCheckpoints(difficulty).includes(room)) return;
        ledger.close({ instant: true }); startRun(value, room - 1, difficulty);
        placePlayer(room - 1);
        showToast(t('sample.shoji.resumed', { room: roomKanji(room - 1) }));
      }
      function openLedger() {
        const terminal = world.terminal();
        if (!active() || localFailure() || currentRoom() !== 0 || !terminal || !shortApproach(player.group.position, terminal.target, 1.4)) return;
        const body = document.createElement('div'); body.className = 'which-shoji-ledger-content';
        const title = document.createElement('h2'); title.textContent = t('sample.shoji.ledger'); body.append(title);
        const hint = document.createElement('p'); hint.textContent = t('sample.shoji.guide'); body.append(hint);
        const modeHeading = document.createElement('h3'); modeHeading.textContent = t('sample.shoji.difficulty'); body.append(modeHeading);
        const modeButtons = document.createElement('div'); modeButtons.className = 'which-shoji-mode-buttons'; body.append(modeButtons);
        const description = document.createElement('p'); body.append(description);
        const heading = document.createElement('h3'); heading.textContent = t('sample.shoji.checkpoints'); body.append(heading);
        const grid = document.createElement('div'); grid.className = 'which-shoji-ledger-slots'; body.append(grid);
        function drawMode() {
          modeButtons.replaceChildren(); grid.replaceChildren();
          const canChange = run?.next === 0 && run.mistakes === 0;
          for (const mode of HORROR_DIFFICULTIES) {
            const button = document.createElement('button'); button.type = 'button'; button.className = 'btn';
            button.textContent = t('sample.shoji.difficulty.' + mode);
            button.setAttribute('aria-pressed', String(mode === difficulty)); button.disabled = !canChange;
            button.addEventListener('click', () => {
              if (!active() || currentRoom() !== 0 || run?.next !== 0 || run.mistakes !== 0) return;
              // Same plan in both modes; the terminal's mesh remains valid.
              difficulty = mode; run = createShojiRun(run.seed, 0, mode); stamina.reset(); lastSaved = -1; lastWards = 0;
              drawMode();
            });
            modeButtons.append(button);
          }
          description.textContent = t('sample.shoji.difficulty.detail.' + difficulty);
          let saves = {};
          try { saves = checkpointsFor(difficulty).load(window.localStorage); } catch { /* Storage may be unavailable. */ }
          for (const room of shojiCheckpoints(difficulty)) {
            const button = document.createElement('button'); button.type = 'button'; button.className = 'btn';
            button.append(roomRuby(roomKanji(room - 1), roomNumber(room - 1))); button.disabled = !canChange || saves[room] === undefined;
            button.addEventListener('click', () => resume(room, saves[room])); grid.append(button);
          }
        }
        drawMode();
        ledger.open({ object: terminal.object, center: [0, 0, 0], size: terminal.size }, body);
      }
      const doorReach = 1.45;
      // Check the same short, unobstructed approach used for hotel interactions.
      const canReachDoor = (position, door) => shortApproach(position, door.target, doorReach) &&
        clearApproach(position, door.target, world.colliders());
      context.register('area', SHOJI_AREA, {
        group, build: world.build, bounds: SHOJI_BOUNDS,
        colliders: () => world.colliders(!player.movement.jump.active && (player.movement.state.deepCrouchBlend > .75 || player.movement.state.proneBlend > .90)), supports: world.supports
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
          if (authority()) startRun(seed());
          else { run = null; receivedSerial = -1; silence = 0; send('join', {}); }
          showToast(t('sample.shoji.guide'));
        }
        if (id === 'which-shoji-exit' && run?.finish()) { sound.stop(); sound.play('success', .6); openResult(); }
        if (id === 'which-shoji-back') run = null;
      });
      hooks.filter('floor:surface', (surface, { x, y, z }) => active() ? surfaceAt(x - SHOJI_ORIGIN.x, y, z - SHOJI_ORIGIN.z) : surface);
      context.menu.add('tools', () => [
        { label: t('sample.shoji.leave'), icon: 'door-open', order: 35, visible: active, run: leaveNow },
        { label: t('sample.shoji.result.open'), icon: 'file-text', order: 36, visible: () => active() && Boolean(localFailure()), run: openResult }
      ]);
      hooks.filter('input:move', move => active() && (disconnectedGuest || localFailure() || run?.difficulty === 'hard' && stamina.exhausted > 0) ? { forward: 0, right: 0 } : move);
      hooks.filter('player:speed', (speed, input) => {
        if (!active() || !run) return speed;
        return run.difficulty === 'hard' ? stamina.speed(input?.dt, input?.sprint) :
          run.encounter?.phase === 'chase' ? Math.max(speed, 3.4) : speed;
      });
      hooks.filter('player:crouch-speed', speed => active() && run?.encounter?.kind === 'chase' ? Math.max(speed, 2.35) : speed);
      hooks.filter('player:low-clearance', required => required || active() && world.lowClearance(player.group.position));
      hooks.filter('player:crouch-depth', deep => deep || active() && world.lowClearance(player.group.position, 1.35));
      hooks.guard('player:stand-from-prone', () => !active() || !world.lowClearance(player.group.position));
      hooks.guard('player:stand', () => !active() || !world.lowClearance(player.group.position));
      for (const name of ['player:posture', 'player:sit', 'player:lie-down', 'player:swing']) hooks.guard(name, () => !active() || !localFailure());
      const reachable = (target, reach = 1.25) => shortApproach(player.group.position, target, reach) &&
        clearApproach(player.group.position, target, world.colliders());
      context.register('interactable', 'which-shoji-lamp', {
        action() {
          const room = currentRoom();
          if (!active() || !run || localFailure() || run.encounter || !run.isBlackout(room) || run.next !== room) return null;
          const lamp = world.lamps.find(l => l.room === room && reachable(l.target));
          if (!lamp) return null;
          return { target: lamp.target, name: t('sample.shoji.lamp'), verb: t('sample.shoji.restore'), reach: 1.25, run: () => {
            if (active() && run && currentRoom() === room && world.lamps.includes(lamp) && reachable(lamp.target) && !requestAction('lamp', room) && run.restoreLight(room)) {
              playSound('key'); showToast(t('sample.shoji.restored'));
            }
          } };
        }
      });
      context.register('interactable', 'which-shoji-charm', {
        action() {
          const room = currentRoom();
          if (!active() || !run || localFailure() || run.encounter || run.inventoryFor(inventoryId()).includes('charm') || run.charmTaken(room) || run.next !== room) return null;
          const charm = world.charms.find(c => c.room === room && reachable(c.target));
          if (!charm) return null;
          return { target: charm.target, name: t('sample.shoji.charm'), verb: t('sample.shoji.take'), reach: 1.25, run: () => {
            if (active() && run && currentRoom() === room && world.charms.includes(charm) && reachable(charm.target) && !requestAction('charm', room) && run.collectCharm(room)) {
              playSound('key'); showToast(t('sample.shoji.charmTaken'));
            }
          } };
        }
      });
      context.register('interactable', 'which-shoji-chest', {
        action() {
          const room = currentRoom();
          if (!active() || !run || localFailure() || run.encounter || run.next !== room || run.hasKey(room)) return null;
          const chest = world.chests.filter(c => c.room === room && !run.searched(room, c.slot) && reachable(c.target))
            .sort((a, b) => Math.hypot(a.target.x - player.group.position.x, a.target.z - player.group.position.z) - Math.hypot(b.target.x - player.group.position.x, b.target.z - player.group.position.z))[0];
          if (!chest) return null;
          return { target: chest.target, name: t('sample.shoji.chest'), verb: t('sample.shoji.search'), reach: 1.25, run: () => {
            if (!active() || !run || currentRoom() !== room || !world.chests.includes(chest) || !reachable(chest.target)) return;
            if (requestAction('search', room, chest.slot)) return;
            const result = run.search(room, chest.slot);
            if (result) { playSound(result === 'charm' || result === 'herb' ? 'key' : result); showToast(t('sample.shoji.' + ({ charm: 'charmTaken', herb: 'herbFound', key: 'keyFound' }[result] ?? 'empty'))); }
          } };
        }
      });
      context.register('interactable', 'which-shoji-shelter', {
        action() {
          const room = currentRoom();
          if (!active() || !run || localFailure() || world.isHidden(room, player.group.position)) return null;
          const shelter = world.shelters.find(s => s.room === room && reachable(s.target));
          if (!shelter) return null;
          return { target: shelter.target, name: t('sample.shoji.screen'), verb: t('sample.shoji.hide'), reach: 1.25, run: () => {
            if (!active() || !run || localFailure() || currentRoom() !== room || !world.shelters.includes(shelter) || !reachable(shelter.target)) return;
            player.sitting.reset(); player.movement.resetPosture();
            player.group.position.set(shelter.position.x, 0, shelter.position.z);
          } };
        }
      });
      context.register('interactable', 'which-shoji-ledger', {
        action() {
          const terminal = world.terminal();
          if (!active() || localFailure() || currentRoom() !== 0 || !terminal || !shortApproach(player.group.position, terminal.target, 1.4)) return null;
          return { target: terminal.target, name: t('sample.shoji.ledger'), verb: t('sample.shoji.read'), reach: 1.4, dialog: true, run: openLedger };
        }
      });
      context.register('interactable', 'which-shoji-door', {
        action() {
          if (!active() || !run || localFailure()) return null;
          const pos = player.group.position, room = currentRoom();
          if (!run.canOpen(room)) return null;
          let best = null, near = doorReach;
          for (const door of world.doors) {
            if (door.room !== room || door.open || run.isSelected(room, door.index)) continue;
            const distance = Math.hypot(pos.x - door.target.x, pos.z - door.target.z);
            if (distance < near && canReachDoor(pos, door)) { best = door; near = distance; }
          }
          if (!best) return null;
          const door = best;
          return {
            target: door.target, name: run.plan[room].mode === 'puzzle' ? CREST_LABELS[door.crest] : door.correct ?
              (room === ROOM_COUNT - 1 ? t('sample.shoji.exit') : roomKanji(room + 1)) : t('sample.shoji.emptyRoom'), verb: t('sample.shoji.open'), reach: doorReach,
            run: () => {
              if (!active() || !run || door.open || currentRoom() !== door.room ||
                  !world.doors.includes(door) || !canReachDoor(player.group.position, door)) return;
              if (requestAction('door', door.room, door.index)) return;
              const result = run.select(door.room, door.index, 'local', Boolean(mp.selfId() && remotes.some(peer => peer.action?.area === SHOJI_AREA)));
              if (!result) return;
              if (result === 'locked') { showToast(t('sample.shoji.locked')); return; }
              door.open = true;
              sound.play('door-impact', .45, stage.hear(door.target), door.target);
              if (result === 'wrong') {
                door.timeout = chapterAt(door.room).wrongSeconds;
                if (run.penalty === 'fright') stamina.fright();
                playSound('warning'); showToast(t('sample.shoji.penalty.' + run.penalty));
              } else if (result === 'seal') {
                door.confirmed = true; playSound('key');
                showToast(t('sample.shoji.seal', { count: kanjiNumber(run.sequenceStep(room)), total: kanjiNumber(run.plan[room].order.length) }));
              } else world.markProgress(run.next);
            }
          };
        }
      });
      let remotes = [];
      const remoteMotion = new Map();
      const companion = context.plugin('ai-companion', { optional: true });
      if (companion) context.register('ai-game', SHOJI_AREA, {
        active: () => active() && authority() && Boolean(run),
        paused: () => context.app.modal.isOpen(),
        calm: () => !run?.encounter,
        world: () => ({ boxes: () => world.colliders(), bounds: SHOJI_BOUNDS }),
        leave: id => { remoteMotion.delete(id); },
        situation: () => [],
        update(body, order, dt, { people = [] } = {}) {
          const action = { area: SHOJI_AREA };
          const base = { order, say: [], action };
          if (!run || run.failure || run.complete || run.failureFor(body.id)) return { ...base, visible: false };
          const friend = people.find(peer => peer.position && peer.action?.area === SHOJI_AREA && !run.failureFor(peer.id));
          const target = friend?.position ?? player.group.position;
          if (roomAt(body.position.z - SHOJI_ORIGIN.z) < 0) return { ...base, place: true };
          if (run.encounter?.kind !== 'chase' && run.encounter) {
            const room = roomAt(body.position.z - SHOJI_ORIGIN.z);
            const shelter = world.shelters.filter(item => item.room === room).sort((a,b) => Math.hypot(a.target.x-body.position.x,a.target.z-body.position.z)-Math.hypot(b.target.x-body.position.x,b.target.z-body.position.z))[0];
            if (shelter) return { ...base, goal: shelter.target, reach: .3, crouch: true, busy: true };
          }
          return { ...base, goal: target, reach: 1.7, run: run.encounter?.kind === 'chase', friend };
        }
      });
      const localFailure = () => run?.failureFor(inventoryId()) ?? run?.failure;
      hooks.on('multiplayer:remotes', list => { remotes = list; });
      const spectating = () => active() && Boolean(mp.selfId() && localFailure() && !run?.failure && !run?.complete);
      const spectatorTarget = () => remotes.find(peer => peer.position && peer.action?.area === SHOJI_AREA && !run?.failureFor(peer.id));
      // The phases of the shared API, for the sounds and the fear of the visitor.
      const horrorPhase = () => {
        const e = run?.encounter;
        if (localFailure()) return 'failed';
        if (run?.complete) return 'complete';
        if (e?.kind === 'chase' && e.phase === 'warning') return 'chase-intro';
        return e?.phase === 'gap' ? 'rebound' : e?.phase || 'safe';
      };
      const fear = () => active() && run && !spectating() ? fearLevel(horrorPhase()) : 0;
      hooks.filter('player:pose-context', pose => active() ? { ...pose, ...fearPose(fear()) } : pose);
      // Night Hotel shows these on the other members' avatars.
      hooks.filter('multiplayer:action', action => active() ? { ...action, hotelFear: fear(), hotelGaze: anxiousGaze(fear()) } : action);
      hooks.guard('view:avatar', () => !spectating());
      hooks.guard('view:arms', () => !spectating());
      hooks.filter('view:override', overridden => {
        if (overridden || !spectating()) return overridden;
        const target = spectatorTarget();
        if (!target) return overridden;
        spectator.follow(target);
        return true;
      });
      function requestAction(kind, room, index = 0) {
        if (authority()) return false;
        if (run && !localFailure()) send('act', { kind, room, index, seed: run.seed, start: run.start });
        return true;
      }
      function hostAct(id, data) {
        if (!run || run.failure || run.failureFor(id) || !data || data.seed !== run.seed || data.start !== run.start || !Number.isInteger(data.room) || !Number.isInteger(data.index)) return;
        const remote = remotes.find(p => p.id === id && p.action?.area === SHOJI_AREA);
        if (!remote?.position) return;
        const { kind, room, index } = data;
        if (!['discard', 'use', 'door', 'search', 'charm', 'lamp'].includes(kind) || index < 0) return;
        if (roomAt(remote.position.z - SHOJI_ORIGIN.z) !== room) return;
        if (kind === 'discard' || kind === 'use') {
          if (kind === 'discard') run.discardItem(index, id);
          else if (run.useItem(index, () => true, id)) send('recover', { to: id, seed: run.seed, start: run.start });
          send('state', { seq: ++serial, state: run.snapshot() });
          return;
        }
        if (room !== run.next) return;
        const targets = { door: world.doors, search: world.chests, charm: world.charms, lamp: world.lamps };
        const target = targets[kind]?.find(o => o.room === room && (kind === 'door' ? o.index === index : kind === 'search' ? o.slot === index : true));
        if (!target || !shortApproach(remote.position, target.target, 1.65) || !clearApproach(remote.position, target.target, world.colliders())) return;
        if (kind === 'door') {
          if (target.open) return;
          const result = run.select(room, index, id, true);
          if (!result || result === 'locked') return;
          target.open = true;
          if (result === 'wrong') target.timeout = chapterAt(room).wrongSeconds;
          else if (result === 'seal') target.confirmed = true;
          else world.markProgress(run.next);
        } else if (kind === 'search') run.search(room, index, id);
        else if (kind === 'charm') run.collectCharm(room, id);
        else if (kind === 'lamp') run.restoreLight(room);
        send('state', { seq: ++serial, state: run.snapshot() });
      }
      hooks.on('multiplayer:event', (name, data, { id }) => {
        if (!active()) return;
        if (disconnectedGuest && mp.selfId() && id === mp.hostId()) disconnectedGuest = false;
        if (authority()) {
          if (name === 'which-shoji:act' && mp.members().includes(id)) hostAct(id, data);
          if (name === 'which-shoji:join' && mp.members().includes(id) && run) send('state', { seq: ++serial, state: run.snapshot() });
          return;
        }
        if (id === mp.hostId() && name === 'which-shoji:recover' && data?.to === mp.selfId() && run && data.seed === run.seed && data.start === run.start) {
          if (!localFailure()) { stamina.recover(40); playSound('pickup'); } return;
        }
        if (lastHost !== mp.hostId()) { lastHost = mp.hostId(); receivedSerial = -1; }
        if (id !== mp.hostId() || name !== 'which-shoji:state' || !Number.isSafeInteger(data?.seq) || data.seq <= receivedSerial) return;
        const state = data.state;
        if (!state || !Number.isInteger(state.seed) || !Number.isInteger(state.start) || !HORROR_DIFFICULTIES.includes(state.difficulty)) return;
        if (!run || run.seed !== state.seed || run.start !== state.start || run.difficulty !== state.difficulty) {
          const candidate = createShojiRun(state.seed, state.start, state.difficulty);
          if (!candidate.applySnapshot(state)) return;
          startRun(state.seed, state.start, state.difficulty);
          placePlayer(Math.min(ROOM_COUNT - 1, state.next));
        }
        const wasDead = Boolean(localFailure());
        if (!run.applySnapshot(state)) return;
        if (wasDead && !localFailure()) {
          placePlayer(Math.min(ROOM_COUNT - 1, run.checkpoint));
          stamina.reset(); failureClock = 0; resultShown = false;
          if (context.dialog.isDialogOpen('which-shoji-result')) context.dialog.closeDialog();
        }
        receivedSerial = data.seq; silence = 0;
        world.markProgress(run.next);
      });
      hooks.on('multiplayer:leave', () => {
        if (active() && run && lastHost && !mp.isHost()) disconnectedGuest = true;
        remotes = []; remoteMotion.clear(); receivedSerial = -1; lastHost = null; silence = 0;
      });
      hooks.on('frame', dt => {
        if (!active()) disconnectedGuest = false;
        if (active() && !authority() && mp.selfId()) {
          silence += Math.min(.25, Math.max(0, dt));
          if (silence >= 2) { silence = 0; send('join', {}); }
        }
        const playing = active() && Boolean(run);
        if (playing) context.frame.hideTopBar();
        if (playing !== touchActive) {
          touchActive = playing;
          if (playing) touchUi.enter(); else { touchUi.leave(); sound.stop(); fearExpression.set(false); }
        }
        if (playing) touchUi.update(Boolean(localFailure()), Boolean(localFailure() || run.complete));
        gameHud.hidden = !playing;
        if (!playing || !localFailure()) renderFailureFrame(gameHud, curtain, null);
        progress.hidden = !playing;
        if (!playing) { curtain.hidden = true; if (ledger.active()) ledger.close({ instant: true }); return; }
        const room = currentRoom(), pos = player.group.position;
        const speed = previousPosition ? Math.hypot(pos.x - previousPosition.x, pos.y - previousPosition.y, pos.z - previousPosition.z) / Math.max(.001, dt) : 0;
        previousPosition = { x: pos.x, y: pos.y, z: pos.z };
        const hidden = world.isHidden(room, pos);
        const step = Math.min(.1, Math.max(0, dt));
        const partyPeers = remotes.filter(peer => peer.action?.area === SHOJI_AREA && peer.position);
        const cooperative = Boolean(mp.selfId() && partyPeers.length);
        if (authority() && cooperative && run.encounter) {
          const e = run.encounter;
          for (const peer of [...partyPeers, { id: 'local', position: pos, action: { area: SHOJI_AREA } }]) {
            if (peer.action?.area !== SHOJI_AREA || !peer.position || run.failureFor(peer.id)) continue;
            const at = peer.position, prior = remoteMotion.get(peer.id);
            const moving = prior && Math.hypot(at.x - prior.x, at.z - prior.z) > .025;
            const still = moving || !prior ? 0 : prior.still + step;
            remoteMotion.set(peer.id, { x: at.x, z: at.z, still });
            const peerRoom = roomAt(at.z - SHOJI_ORIGIN.z);
            if (peerRoom !== e.room) continue;
            const sheltered = world.isHidden(peerRoom, at);
            if (e.phase === 'passing' && e.time >= .65 && !sheltered && (e.kind !== 'listener' || still < .60)) run.eliminate(peer.id, e.kind, peerRoom);
            if (e.phase === 'chase') {
              const progress = (roomCentre(peerRoom) + ROOM_DEPTH / 2 - (at.z - SHOJI_ORIGIN.z)) / ROOM_DEPTH;
              if (progress < -.18 + 1.24 * (e.time / e.duration)) run.eliminate(peer.id, 'chase', peerRoom);
            }
          }
        }
        const previousCheckpoint = run.checkpoint;
        if (authority() && cooperative && run.failureFor('local') && partyPeers.every(peer => run.failureFor(peer.id))) run.failParty(run.encounter?.kind ?? 'chase');
        const leader = cooperative && run.failureFor('local') ? partyPeers.find(peer => !run.failureFor(peer.id))?.position ?? pos : pos;
        const leaderRoom = roomAt(leader.z - SHOJI_ORIGIN.z);
        if (authority()) run.tick(step, { cooperative, room: leaderRoom, speed, hidden, progress: (roomCentre(leaderRoom) + ROOM_DEPTH / 2 - (leader.z - SHOJI_ORIGIN.z)) / ROOM_DEPTH });
        if (authority() && run.checkpoint !== previousCheckpoint) {
          if (run.revive('local')) { placePlayer(run.checkpoint); stamina.reset(); failureClock = 0; resultShown = false; }
          for (const peer of remotes) if (peer.action?.area === SHOJI_AREA) run.revive(peer.id);
        }
        if (run.difficulty === 'hard') {
          stamina.tick(step, player.sitState.active);
          if (stamina.takeExhaustion() && !localFailure()) {
            playExhaustion(player);
            sound.play('exhausted-breath', .45, undefined, pos);
          }
        }
        if (lastWards !== run.wards) { lastWards = run.wards; playSound('key'); showToast(t('sample.shoji.warded')); }
        if (authority() && mp.selfId()) {
          syncClock += step;
          if (syncClock >= .25) { syncClock = 0; send('state', { seq: ++serial, state: run.snapshot() }); }
        }
        world.update(dt, camera, room, reducedMotion.matches, run);
        const e = run.encounter;
        const phase = horrorPhase(), level = fear();
        fearExpression.set(level > 0, level, phase);
        fearExpression.update(step);
        sound.update(step, { phase, room: room + 1, hidden, chaseTime: e?.time }, name => sound.play(name, .22));
        gameHud.dataset.phase = localFailure() ? 'failed' : e?.phase || 'playing';
        gameHud.dataset.hidden = String(hidden);
        const cue = e ? e.room + ':' + e.phase + ':' + e.pass : '';
        if (cue !== lastCue) {
          if (e?.kind === 'chase' && e.phase === 'chase') sound.play('chaser-rise', .85);
          else if (e) playSound(e.kind === 'listener' ? 'listener' : 'warning', .7);
          lastCue = cue;
        }
        if (localFailure()) {
          if (!failureClock) playSound('failure', .8);
          failureClock += step;
          const frame = failureFrame(failureClock, reducedMotion.matches);
          renderFailureFrame(gameHud, curtain, frame);
          if (frame.ready && !resultShown) resultShown = openResult();
        }
        const label = roomKanji(Math.min(room, ROOM_COUNT - 1)) + ' / ' + daijiNumber(ROOM_COUNT);
        if (progressNumber.dataset.label !== label) {
          progressNumber.dataset.label = label;
          progressNumber.replaceChildren(roomRuby(label, roomNumber(Math.min(room, ROOM_COUNT - 1)) + ' / ' + ROOM_COUNT));
        }
        const plan = run.plan[room];
        const objective = !plan ? t('sample.shoji.exit') : run.isBlackout(room) ? t('sample.shoji.objective.blackout') :
          plan.mode === 'puzzle' ? t('sample.shoji.rule.' + plan.rule, { count: kanjiNumber(run.sequenceStep(room)), total: kanjiNumber(plan.order.length) }) :
          plan.mode === 'key' && !run.hasKey(room) ? t('sample.shoji.objective.key') : t('sample.shoji.objective.passage');
        const title = (plan ? t('sample.shoji.chapter.' + chapterAt(room).id) + ' · ' : '') + t('sample.shoji.difficulty.' + run.difficulty);
        if (progressTitle.textContent !== title) progressTitle.textContent = title;
        const detail = localFailure() ? t('sample.shoji.failed') : e ?
          t('sample.shoji.encounter.' + e.kind + '.' + e.phase, { time: Math.ceil(e.duration - e.time) }) +
          (e.kind === 'chase' && world.lowClearance(pos, 1.35) ? ' · ' + t('sample.shoji.crouch') : '') : objective;
        progress.classList.toggle('danger', Boolean(e || localFailure()));
        const urgent = Boolean(e || localFailure());
        instruction(detail, urgent, urgent);
        const items = run.inventoryFor(inventoryId()).map(code => t('sample.shoji.' + code));
        if (run.hasKey(room) && run.next === room) items.unshift(t('sample.shoji.keyCarried'));
        slots.forEach(({ slot, label }, i) => {
          const item = items[i] || '';
          if (label.textContent !== item) label.textContent = item;
          slot.dataset.empty = String(!item); slot.title = item;
          slot.disabled = !item || Boolean(localFailure() || run.complete);
          slot.setAttribute('aria-label', item || t('hotel.emptySlot'));
        });
        staminaMeter.hidden = run.difficulty !== 'hard'; staminaMeter.value = stamina.value;
        if (!localFailure() && room !== lastSaved && room <= run.next && shojiCheckpoints(run.difficulty).includes(room + 1)) {
          lastSaved = room;
          try { if (checkpointsFor(run.difficulty).save(window.localStorage, room + 1, run.seed)) showToast(t('sample.shoji.saved')); } catch { /* Storage may be unavailable. */ }
        }
      });
      context.onDispose(() => {
        if (touchActive) touchUi.leave();
        fearExpression.set(false);
        inward(); back(); finish();
        sound.dispose(); ledger.dispose(); gameHud.remove(); world.dispose();
      });
    }
  };
}
