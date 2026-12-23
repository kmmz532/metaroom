import { GLOW_COLOR, GLOW_RANGE, glowIntensity } from '../night-hotel/api/glowstick.js';
import * as THREE from 'three';
import { clearApproach, shortApproach, createCheckpointStore, failureFrame, renderFailureFrame, createHorrorInstruction, createStamina, EXHAUSTION_ACTION, createStaminaMeter, createInventorySlots, registerSlotKeys, createStateChannel, createHotelSound, createHotelTouchUi, createStageActor, createRoomCamera, createSpectatorView, createFearExpression, fearLevel, fearPose, fearAction, playExhaustion, HORROR_DIFFICULTIES } from '../night-hotel/api/index.js';
import { createHorrorAtmosphere } from '../night-hotel/api/atmosphere.js';
import { shojiLighting, shojiVibration } from '../../rooms/which-shoji/lighting.js';
import { closetMotionFrame, fabricMotionFrame, fabricPose } from './shelter-motion.js';
import { createSurfaceView } from 'metaroom/ui/surface-view.js';
import { reducedMotion } from 'metaroom/reduced-motion.js';
import { createShojiRun, shojiCheckpoints, LANTERN_SECONDS } from './game.js';
import { createShojiCompanion, shojiHorrorPhase, shojiFearPhase } from './companion-game.js';
import { updateShojiParty } from './party.js';
import { ledgerView, shojiResultView } from './views.js';
import { createDoorCamera, keepCameraOutsideFurniture, updateCutaway } from '../../rooms/night-hotel/cutaway.js';
import { playReach } from '../night-hotel/animation.js';
import { motionDelay } from '../night-hotel/interaction-motion.js';
import { potThrowAction, sendPotAction, receivePotAction } from './pot-motion.js';
import { POT_READY } from '../../rooms/which-shoji/pot-motion.js';
import { potParams } from '../../rooms/which-shoji/breakable-pot.js';
import { DISPLAY_POT_SLOT } from '../../rooms/which-shoji/display-pot.js';
import { isContainer, searchInteraction, searchNode } from '../../rooms/which-shoji/container-contents.js';
import { visitShojiReception } from './entry.js';
import { createPassage } from './passage.js';
import { threatWarningSound } from '../night-hotel/api/sound.js';
import { slideUrl } from './sound.js';
import { ENTRANCE_OPENING_X } from '../../rooms/which-shoji/entrance.js';
import { createItemThumbnails } from '../../rooms/night-hotel/items.js';
import { SHOJI_ITEMS, lanternModel } from '../../rooms/which-shoji/items.js';
import '../night-hotel/style.css';
import './style.css';
import { createWhichShoji } from '../../rooms/which-shoji/index.js';
import { requiresCover } from '../../rooms/which-shoji/shelter-layout.js';
import { chapterAt, CREST_LABELS, kanjiNumber, daijiNumber, ENTRY, ROOM_COUNT, ROOM_DEPTH, SHOJI_ROOM, SHOJI_ORIGIN, SPAWN, roomKanji, roomNumber } from '../../rooms/which-shoji/layout.js';
import { GARDEN } from '../../rooms/garden/layout.js';
import { RYOKAN_SITE } from '../../rooms/garden/ryokan-site.js';

// Rooms that still say where to go; later ones show a task only when there is one.
const INTRO_ROOMS = 3;
// On either side of the entrance: where the visitor takes hold of the door, and where the walk through it ends.
const FACADE = GARDEN.z + RYOKAN_SITE.z + RYOKAN_SITE.depth / 2, WALL = SHOJI_ORIGIN.z + ROOM_DEPTH / 2 - .11;
const OUTSIDE = { x: GARDEN.x + RYOKAN_SITE.x + ENTRANCE_OPENING_X, z: FACADE + 1 }, OUTSIDE_DOOR = { x: OUTSIDE.x, z: FACADE + .42 };
const INSIDE = { x: SHOJI_ORIGIN.x - ENTRANCE_OPENING_X, z: WALL - 1 }, INSIDE_DOOR = { x: INSIDE.x, z: WALL - .42 };
const GATE = { x: GARDEN.x + RYOKAN_SITE.x, z: GARDEN.z + RYOKAN_SITE.entranceZ };
const RETURN = { x: GATE.x, z: GARDEN.z + RYOKAN_SITE.returnZ };
const checkpointsFor = difficulty => createCheckpointStore('metaroom.which-shoji.checkpoints.v1' + (difficulty === 'hard' ? '.hard' : ''), shojiCheckpoints(difficulty));
const seed = () => crypto.getRandomValues(new Uint32Array(1))[0];

export default function whichShoji() {
  return {
    id: SHOJI_ROOM, requires: ['portal', 'audio', 'multiplayer'], optional: ['ai-companion'],
    setup(context) {
      const { render: { scene, camera }, player, hooks, t, ui: { showToast } } = context;
      const portal = context.plugin('portal');
      const mp = context.plugin('multiplayer');
      const authority = () => !disconnectedGuest && (!mp.selfId() || mp.isHost());
      const inventoryId = () => authority() ? 'local' : mp.selfId() ?? lastGuestId;
      let lastGuestId = 'local';
      const send = (kind, data) => hooks.emit('multiplayer:send', `which-shoji:${kind}`, data);
      const states = createStateChannel(message => send('state', message));
      const publish = () => states.publish(run.snapshot());
      let syncClock = 0, silence = 0;
      let disconnectedGuest = false;
      const sound = createHotelSound(context.plugin('audio'), {
        reception: 'ryokan-reception',
        recordings: { 'loop-ryokan-reception': new URL('./assets/loop-ryokan-reception.mp3', import.meta.url).href,
          'shoji-slide': slideUrl(), 'shoji-pot-smash': slideUrl('smash'), ...Object.fromEntries(['chest', 'basket', 'jar', 'stand'].map(kind => [`shoji-search-${kind}`, slideUrl(kind)])) }
      });
      const playSound = (kind, gain) => sound.play(({ key: 'pickup', empty: 'door-impact', failure: 'fail' })[kind] || kind, gain);
      const group = new THREE.Group();
      group.visible = false; scene.add(group);
      const heldLantern = lanternModel(); heldLantern.visible = false; scene.add(heldLantern);
      const glowLight = new THREE.PointLight(GLOW_COLOR, 0, GLOW_RANGE, 2);
      glowLight.visible = false; scene.add(glowLight);
      const remoteLanterns = new Map();
      const lanternHand = new THREE.Vector3();
      const world = createWhichShoji(group);
      context.register('avatar-action', 'shoji-pot-throw', potThrowAction);
      const atmosphere = createHorrorAtmosphere(scene, { background: new THREE.Color(0x0c0908), fog: new THREE.FogExp2(0x0c0908, .075), ambient: .22 });
      const stamina = createStamina();
      const stage = createStageActor(player);
      const spectator = createSpectatorView(player);
      const fearExpression = createFearExpression();
      const active = () => portal.room() === SHOJI_ROOM;
      let run = null, difficulty = 'classic', lastSaved = -1, previousPosition = null, lastCue = '', failureClock = 0, resultShown = false, lastWards = 0;
      const curtain = document.createElement('div'); curtain.className = 'night-hotel-failure'; curtain.hidden = true;
      const failureTitle = document.createElement('span'); failureTitle.textContent = t('sample.shoji.failed');
      curtain.append(failureTitle); curtain.setAttribute('aria-hidden', 'true');
      const progress = document.createElement('div');
      progress.className = 'night-hotel-panel which-shoji-room-panel'; progress.hidden = true;
      const progressNumber = document.createElement('strong');
      const roomName = document.createElement('span'), roomCount = document.createElement('small');
      roomCount.textContent = '/ ' + daijiNumber(ROOM_COUNT);
      progressNumber.append(roomName, roomCount);
      let images = {}, drawn = null;
      const drawItems = () => drawn ??= createItemThumbnails(context.render.renderer, SHOJI_ITEMS).then(urls => { images = urls; });
      const objectivePanel = document.createElement('div'); objectivePanel.className = 'night-hotel-objective';
      const progressRule = document.createElement('p'); objectivePanel.append(progressRule);
      const guide = document.createElement('div'); guide.className = 'night-hotel-guide'; guide.hidden = true;
      const guideText = document.createElement('p'); guideText.setAttribute('aria-live', 'polite'); guide.append(guideText);
      const instruction = createHorrorInstruction(progressRule, guide);
      const progressItems = document.createElement('div'); progressItems.className = 'night-hotel-inventory';
      // The key of the room is shown first, in front of the items that can be used or discarded.
      const keyShown = () => run.hasKey(currentRoom()) && run.next === currentRoom();
      const itemAction = (kind, apply) => slot => {
        if (!active() || !run || localFailure() || run.complete) return;
        const offset = slot - Number(keyShown());
        if (run.lanternFor(inventoryId()) && offset === 0) {
          if (kind === 'use') toggleLantern();
          return;
        }
        const index = offset - Number(Boolean(run.lanternFor(inventoryId())));
        if (index < 0) return;
        if (kind === 'use' && run.inventoryFor(inventoryId())[index] === 'lantern' && occupiedShelter()) {
          showToast(t('sample.shoji.lanternSheltered')); return;
        }
        if (!requestAction(kind, currentRoom(), index)) apply(index);
      };
      const useItem = itemAction('use', index => {
        const item = run.inventoryFor('local')[index];
        if (run.useItem(index, amount => stamina.recover(amount), 'local', currentRoom())) {
          sound.play('pickup', .5);
          if (item === 'talisman') showToast(t('sample.shoji.talismanUsed'));
          if (item === 'lantern') showToast(t('sample.shoji.lanternUsed'));
        } else if (item === 'talisman') {
          const reason = run.talismanUnavailableReason(currentRoom());
          showToast(t('sample.shoji.talisman.' + (reason ?? 'unavailable')));
        }
        else if (item === 'lantern') showToast(t('sample.shoji.lanternActive'));
      });
      const slots = createInventorySlots({
        container: progressItems, emptyLabel: t('hotel.emptySlot'), onUse: useItem,
        onDiscard: itemAction('discard', index => run.discardItem(index))
      });
      registerSlotKeys({ hooks, app: context, enabled: () => active() && Boolean(run) && !localFailure(), press: useItem });
      const effects = document.createElement('div'); effects.className = 'night-hotel-status';
      const glowEffect = document.createElement('div'); glowEffect.dataset.effect = ''; glowEffect.hidden = true;
      effects.append(glowEffect);
      const staminaMeter = createStaminaMeter(progressItems, t('sample.shoji.stamina'));
      progress.append(progressNumber);
      const gameHud = document.createElement('section');
      gameHud.className = 'night-hotel-hud which-shoji-hud'; gameHud.hidden = true;
      const vignette = document.createElement('div'); vignette.className = 'night-hotel-vignette';
      gameHud.append(vignette, curtain, progress, objectivePanel, guide, progressItems, effects); document.body.append(gameHud);
      const touchUi = createHotelTouchUi({ hud: gameHud, app: context, hooks, player, t });
      let touchActive = false, lastUnease = -1, rattleClock = 0, shakeClock = 0;
      const ledger = createSurfaceView({ camera, modal: context.ui.modal, hooks, id: 'which-shoji-ledger',
        label: t('sample.shoji.ledger'), closeLabel: t('metaroom.dialog.close'), className: 'hotel-monitor which-shoji-ledger' });
      const currentRoom = () => Math.max(0, world.roomAt(player.group.position));
      function startRun(value, start = 0, mode = difficulty) {
        difficulty = mode; stamina.reset(); lastWards = 0;
        coveredShelter = hiding = pending = null;
        run = createShojiRun(value, start, difficulty); lastSaved = -1; previousPosition = null; lastCue = ''; failureClock = 0; resultShown = false;
        curtain.hidden = true;
        remoteMotion.clear(); lastUnease = -1; rattleClock = shakeClock = 0;
        world.reset(run.plan, start);
      }
      // Both the garden doorway and location-menu travel initialise the same reception.
      function enterReception() {
        disconnectedGuest = false;
        if (authority()) startRun(seed());
        else {
          run = null; coveredShelter = hiding = pending = null;
          states.reset(); silence = 0;
          world.reset();
          send('join', {});
        }
      }
      function visitFirstRoom() {
        return visitShojiReception({ portal, player, enterReception, placeReception: () => placePlayer(0) });
      }
      function placePlayer(index) {
        stage.place(world.spawn(index), world.yaw(index));
        previousPosition = null;
      }
      function retry() {
        if (!active() || !run?.failure || !authority()) return;
        const { seed, checkpoint, difficulty: mode } = run;
        context.ui.dialog.closeDialog(); startRun(seed, checkpoint, mode); placePlayer(checkpoint);
        showToast(t('sample.shoji.resumed', { room: roomKanji(checkpoint) }));
      }
      function leaveNow() {
        if (!active() || portal.isUsing()) return;
        if (context.ui.dialog.isDialogOpen('which-shoji-result')) context.ui.dialog.closeDialog();
        ledger.close({ instant: true }); run = null; curtain.hidden = true;
        coveredShelter = hiding = pending = null;
        sound.stop(); atmosphere.leave();
        portal.setRoom('garden'); stage.place(RETURN, 0);
      }
      function openResult() {
        if (!run || (!localFailure() && !run.complete)) return false;
        const failure = localFailure();
        const retryable = failure && active() && run.failure;
        const body = shojiResultView(run, failure, {
          t, note: retryable && !authority() ? t('sample.shoji.result.hostRetry') : '',
          actions: active() && (retryable || run.complete) ? [
            ...(retryable && authority() ? [{ label: t('sample.shoji.retry', { room: roomKanji(run.checkpoint) }), run: retry, primary: true }] : []),
            { label: t('sample.shoji.leave'), run: leaveNow }
          ] : []
        });
        return Boolean(context.ui.dialog.openDialog('which-shoji-result', t(localFailure() ? 'sample.shoji.failed' : 'sample.shoji.cleared'), body));
      }
      function resume(room, value) {
        if (!active() || currentRoom() !== 0 || run?.next !== 0 || !shojiCheckpoints(difficulty).includes(room)) return;
        ledger.close({ instant: true }); startRun(value, room - 1, difficulty);
        placePlayer(room - 1);
        showToast(t('sample.shoji.resumed', { room: roomKanji(room - 1) }));
      }
      // As with the hotel's terminal, the ledger is out of use once the first door is open.
      function usableLedger() {
        const terminal = world.terminal();
        return active() && !localFailure() && currentRoom() === 0 && run?.next === 0 && terminal &&
          shortApproach(player.group.position, terminal.target, 1.4) ? terminal : null;
      }
      function openLedger(tab = 'mode', focus = null) {
        const terminal = usableLedger();
        if (!terminal) return;
        const editable = authority() && run.mistakes === 0;
        let saves = {};
        try { saves = checkpointsFor(difficulty).load(window.localStorage); } catch { /* Storage may be unavailable. */ }
        const view = ledgerView(tab, {
          t, difficulty, saves, open: openLedger, resume: editable ? resume : null,
          select: editable ? mode => {
            if (!active() || currentRoom() !== 0 || run?.next !== 0 || run.mistakes !== 0) return;
            // Same plan in both modes; the terminal's mesh remains valid.
            difficulty = mode; run = createShojiRun(run.seed, 0, mode); stamina.reset(); lastSaved = -1; lastWards = 0;
            openLedger('mode', 'panel');
          } : null
        });
        ledger.open({ object: terminal.object, center: [0, 0, 0], size: terminal.size }, view.body);
        view.focus(focus);
      }
      const doorReach = 1.45;
      // Check the same short, unobstructed approach used for hotel interactions.
      const canReachDoor = (position, door) => shortApproach(position, door.target, doorReach) &&
        clearApproach(position, door.target, world.colliders());
      context.register('room', SHOJI_ROOM, {
        group, build: world.build, bounds: world.bounds,
        colliders: () => world.colliders(!player.movement.jump.active && (player.movement.state.deepCrouchBlend > .75 || player.movement.state.proneBlend > .90)), supports: world.supports
      });
      // The same doors stand on the façade in the garden and at the back of the reception.
      let facade = null;
      const outer = () => (facade ??= scene.getObjectByName('ryokan-garden-entrance')?.userData.entrance ?? null);
      const passage = createPassage({ walkTo: stage.walkTo, reach: handle => playReach(player, handle),
        sound: at => sound.play('shoji-slide', .6, undefined, at) });
      // A hand reaches out first, and the action follows when it arrives.
      let pending = null, hiding = null, coveredShelter = null;
      const occupiedShelter = () => active() && coveredShelter && coveredShelter.run === run && !localFailure() &&
        world.coveredShelterAt(currentRoom(), player.group.position) === coveredShelter.shelter ? coveredShelter.shelter : null;
      function leaveShelter() {
        const spot = occupiedShelter();
        if (!spot) return;
        coveredShelter = null;
        if (spot.kind === 'closet') {
          hiding = { run, exit: spot };
        } else {
          hiding = { run, exit: spot };
        }
      }
      function reachFor(node, mode, act) {
        if (pending) return;
        if (!node || player.sitState.active || player.movement.isProne()) { act(); return; }
        playReach(player, node, mode);
        pending = { time: motionDelay(mode), act, run };
      }
      function updateReach(dt) {
        if (!pending) return;
        const current = pending;
        if (!active() || run !== current.run || localFailure()) { pending = null; return; }
        if (current.walk) {
          if (run.encounter || !stage.approachClear(player.group.position, current.walk)) { pending = null; return; }
          if (stage.walkTo(current.walk, dt, 1.65)) { pending = null; current.act(); }
          return;
        }
        current.time -= dt;
        if (current.time <= 0) { pending = null; current.act(); }
      }
      // Explicit scripted traversal keeps the closet collider solid for
      // everyone else. Only the action owner may cross the opening.
      function updateCloset(motion, spot, entering, dt) {
        const yaw = Math.atan2(spot.target.x - spot.position.x, spot.target.z - spot.position.z);
        const actor = player.group;
        if (motion.elapsed === undefined) {
          motion.elapsed = 0;
          sound.play('shoji-slide', .55, stage.hear(spot.target), spot.target);
          if (entering) playReach(player, spot.closetDoor.handle);
          actor.rotation.y = entering ? yaw + Math.PI : yaw;
          if (player.firstPerson()) player.view.setYaw(actor.rotation.y);
        }
        motion.elapsed += dt;
        const frame = motion.closetFrame = closetMotionFrame(motion.elapsed, entering, reducedMotion.matches);
        actor.position.set(THREE.MathUtils.lerp(spot.target.x, spot.position.x, frame.travel), 0,
          THREE.MathUtils.lerp(spot.target.z, spot.position.z, frame.travel));
        if (frame.walking) player.gait.advance(dt, 1.8);
        if (frame.done) {
          actor.rotation.y = yaw;
          if (entering) {
            if (player.firstPerson()) player.view.setYaw(yaw);
            coveredShelter = { run, shelter: spot };
          }
          sound.play('shoji-slide', .38, stage.hear(spot.target), spot.target);
          hiding = null;
        }
        return frame.walking;
      }
      function updateFabric(motion, spot, entering, dt) {
        if (motion.elapsed === undefined) {
          motion.elapsed = 0;
          motion.fromYaw = player.group.rotation.y;
          motion.yaw = spot.kind === 'futon' ? world.yaw(spot.room) :
            Math.atan2(spot.position.x - spot.target.x, spot.position.z - spot.target.z);
          sound.play('shoji-search-stand', .4, stage.hear(spot.target), spot.target);
        }
        motion.elapsed += dt;
        const frame = motion.fabricFrame = fabricMotionFrame(spot.kind, motion.elapsed, entering, reducedMotion.matches);
        const actor = player.group;
        const delta = Math.atan2(Math.sin(motion.yaw - motion.fromYaw), Math.cos(motion.yaw - motion.fromYaw));
        actor.rotation.y = motion.fromYaw + delta * (reducedMotion.matches ? 1 : THREE.MathUtils.smoothstep(motion.elapsed, 0, .38));
        if (player.firstPerson()) player.view.setYaw(actor.rotation.y);
        actor.position.set(THREE.MathUtils.lerp(spot.target.x, spot.position.x, frame.travel), 0,
          THREE.MathUtils.lerp(spot.target.z, spot.position.z, frame.travel));
        if (frame.done) {
          if (entering) coveredShelter = { run, shelter: spot };
          else { player.movement.resetPosture(); player.sitting.reset(); }
          hiding = null;
        }
        return false;
      }
      // Walk round the end of the folding screen instead of appearing behind it.
      context.register('movement', 'which-shoji-hide', {
        active: () => Boolean(hiding || occupiedShelter()),
        update(dt) {
          if (occupiedShelter()) return false;
          if (!hiding || !active() || run !== hiding.run || localFailure()) { hiding = null; return false; }
          if (hiding.exit?.kind === 'closet') return updateCloset(hiding, hiding.exit, false, dt);
          if (hiding.exit) return updateFabric(hiding, hiding.exit, false, dt);
          if (hiding.path.length && stage.walkTo(hiding.path[0], dt, 2.6)) hiding.path.shift();
          if (!hiding.path.length && hiding.cover?.kind === 'closet') {
            const spot = hiding.cover;
            if (!world.shelters.includes(spot) || !shelterAvailable(spot)) { hiding = null; return false; }
            return updateCloset(hiding, spot, true, dt);
          }
          if (!hiding.path.length && hiding.cover) {
            const spot = hiding.cover;
            if (!world.shelters.includes(spot) || !shelterAvailable(spot)) { hiding = null; return false; }
            return updateFabric(hiding, spot, true, dt);
          }
          if (!hiding.path.length) {
            hiding = null;
          }
          return true;
        }
      });
      hooks.filter('player:walking', walking => walking || passage.walking() || Boolean(hiding?.closetFrame?.walking || pending?.walk));
      hooks.guard('action:find', () => !active() || !pending && !hiding);
      hooks.filter('render:rate', rate => outer()?.moving() || active() && (pending || hiding || world.entrance()?.moving() || world.doorsMoving()) ? Math.max(rate, 60) : rate);
      const inward = portal.add({
        id: 'which-shoji-entrance', rooms: ['garden', SHOJI_ROOM], anchor: GATE,
        reach: 1.3, teleport: true, name: 'Which Shoji', verb: () => t('sample.shoji.enter'),
        canUse: () => portal.room() === 'garden', destination: () => INSIDE_DOOR, facing: () => Math.PI,
        prepare: passage.leave(outer, OUTSIDE, OUTSIDE_DOOR), finish: passage.arrive(world.entrance, SPAWN)
      });
      const leave = (id, anchor, canUse = () => true, way = {}) => portal.add({
        id, rooms: [SHOJI_ROOM, 'garden'], anchor, reach: 1.3, teleport: true,
        name: () => t('sample.portal.garden'), verb: () => t('sample.shoji.leave'),
        canUse: () => active() && canUse(), destination: () => RETURN, facing: () => 0, ...way
      });
      const back = leave('which-shoji-back', ENTRY, undefined, { destination: () => OUTSIDE_DOOR,
        prepare: passage.leave(world.entrance, INSIDE, INSIDE_DOOR), finish: passage.arrive(outer, RETURN) });
      const finish = leave('which-shoji-exit', world.exitAnchor,
        () => Boolean(run?.ready));
      hooks.on('portal:enter', ({ id }) => {
        if (id === 'which-shoji-entrance') enterReception();
        if (id === 'which-shoji-exit' && run?.finish()) { sound.stop(); sound.play('success', .6); openResult(); }
        if (id === 'which-shoji-back') run = null;
      });
      hooks.filter('floor:surface', (surface, { x, y, z }) => active() ? world.surface(x, y, z) : surface);
      context.menu.add('tools', () => [
        { label: t('sample.shoji.leave'), icon: 'door-open', order: 35, visible: active, run: leaveNow },
        { label: t('sample.shoji.result.open'), icon: 'file-text', order: 36, visible: () => active() && Boolean(localFailure()), run: openResult }
      ]);
      hooks.filter('input:move', move => active() && (disconnectedGuest || pending || localFailure() || run?.difficulty === 'hard' && stamina.exhausted > 0) ? { forward: 0, right: 0 } : move);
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
      for (const name of ['player:posture', 'player:sit', 'player:lie-down', 'player:swing']) hooks.guard(name, () => !active() || !localFailure() && !occupiedShelter());
      hooks.guard('player:height', () => !occupiedShelter() && hiding?.cover?.kind !== 'closet' && hiding?.exit?.kind !== 'closet');
      const reachable = (target, reach = 1.25, lineOfSight = true) => !occupiedShelter() && shortApproach(player.group.position, target, reach) &&
        (!lineOfSight || clearApproach(player.group.position, target, world.colliders()));
      context.register('interactable', 'which-shoji-lamp', {
        action() {
          const room = currentRoom();
          if (!active() || !run || localFailure() || run.encounter || !run.isBlackout(room) || !run.canInteractRoom(room)) return null;
          const lamp = world.lamps.find(l => l.room === room && reachable(l.target));
          if (!lamp) return null;
          return { target: lamp.target, name: t('sample.shoji.lamp'), verb: t('sample.shoji.restore'), reach: 1.25, run: () => reachFor(lamp.indicator, 'reach', () => {
            if (active() && run && currentRoom() === room && world.lamps.includes(lamp) && reachable(lamp.target) && !requestAction('lamp', room) && run.restoreLight(room)) {
              playSound('key'); showToast(t('sample.shoji.restored'));
            }
          }) };
        }
      });
      context.register('interactable', 'which-shoji-charm', {
        action() {
          const room = currentRoom();
          if (!active() || !run || localFailure() || run.encounter || run.inventoryFor(inventoryId()).includes('charm') || run.charmTaken(room) || !run.canInteractRoom(room)) return null;
          const charm = world.charms.find(c => c.room === room && reachable(c.target, 1.25, false));
          if (!charm) return null;
          return { target: charm.target, name: t('sample.shoji.charm'), verb: t('sample.shoji.take'), reach: 1.25, run: () => reachFor(charm.object, 'pickup', () => {
            if (active() && run && currentRoom() === room && world.charms.includes(charm) && reachable(charm.target, 1.25, false) && !requestAction('charm', room) && run.collectCharm(room)) {
              playSound('key'); showToast(t('sample.shoji.charmTaken'));
            }
          }) };
        }
      });
      context.register('interactable', 'which-shoji-chest', {
        action() {
          const room = currentRoom();
          if (!active() || !run || localFailure() || run.encounter || !run.canInteractRoom(room)) return null;
          const chest = world.chests.filter(c => c.room === room && searchInteraction(run, c) && reachable(c.target, 1.25, false))
            .sort((a, b) => Math.hypot(a.target.x - player.group.position.x, a.target.z - player.group.position.z) - Math.hypot(b.target.x - player.group.position.x, b.target.z - player.group.position.z))[0];
          if (!chest) return null;
          const action = searchInteraction(run, chest);
          if (action === 'break') {
            return { target: chest.target, name: t(chest.slot === DISPLAY_POT_SLOT ? 'sample.shoji.displayPot' : 'sample.shoji.breakablePot'), verb: t('sample.shoji.smash'), reach: 1.25, run: () => {
              if (pending || !active() || !run || localFailure() || currentRoom() !== room || !reachable(chest.target, 1.25, false)) return;
              const startThrow = () => {
                if (!run || localFailure() || currentRoom() !== room || !world.chests.includes(chest) ||
                    run.potBroken(room, chest.slot) || !reachable(chest.target, 1.25, false)) return;
                const params = potParams(chest);
                if (!requestAction('break', room, chest.slot) && !run.breakPot(room, chest.slot)) return;
                if (!reducedMotion.matches) {
                  player.playEmote('shoji-pot-throw', potThrowAction(params), params);
                  pending = { time: POT_READY, act: () => {}, run };
                }
              };
              player.sitting.reset(); player.movement.resetPosture();
              if (Math.hypot(player.group.position.x - chest.target.x, player.group.position.z - chest.target.z) > .25 &&
                  stage.approachClear(player.group.position, chest.target)) {
                pending = { walk: chest.target, act: startThrow, run };
              } else startThrow();
            } };
          }
          const pickup = action === 'search';
          const item = pickup ? (isContainer(chest) ? run.revealedItem(room, chest.slot) : run.visibleSupply(room, chest.slot)) : null;
          const name = item ? item === 'key' ? 'keyCarried' : item : chest.kind ?? 'chest';
          return { target: chest.target, name: t(name === 'glowstick' ? 'hotel.glowstick' : 'sample.shoji.' + name), verb: t(pickup ? 'sample.shoji.take' : chest.kind === 'stand' ? 'sample.shoji.liftCover' : 'sample.shoji.openContainer'), reach: 1.25, run: () => reachFor(searchNode(chest, action), pickup ? 'pickup' : 'reach', () => {
            if (!active() || !run || currentRoom() !== room || !world.chests.includes(chest) || !reachable(chest.target, 1.25, false) || searchInteraction(run, chest) !== action) return;
            if (requestAction(action, room, chest.slot)) return;
            if (action === 'openContainer') {
              const result = run.openContainer(room, chest.slot);
              if (result === 'empty') pending = { run, time: reducedMotion.matches ? 0 : .8, act: () => showToast(t('sample.shoji.empty')) };
              return;
            }
            const result = run.search(room, chest.slot, 'local', isContainer(chest));
            if (result === 'full') { showToast(t('sample.shoji.full')); return; }
            if (result) { showToast(t('sample.shoji.' + ({ charm: 'charmTaken', herb: 'herbFound', talisman: 'talismanFound', lantern: 'lanternFound', glowstick: 'glowstickFound', key: 'keyFound' }[result] ?? 'empty'))); }
          }) };
        }
      });
      context.register('interactable', 'which-shoji-shelter', {
        action() {
          const room = currentRoom();
          if (!active() || !run || localFailure()) return null;
          const covered = occupiedShelter();
          if (covered) return { target: player.group.position, name: t('sample.shoji.' + covered.kind), verb: t('sample.shoji.unhide'), reach: 1.25, run: leaveShelter };
          if (world.isHidden(room, player.group.position)) return null;
          const shelter = world.shelters.filter(s => s.room === room && reachable(s.target) &&
            shelterAvailable(s))
            .sort((a, b) => Math.hypot(a.target.x - player.group.position.x, a.target.z - player.group.position.z) - Math.hypot(b.target.x - player.group.position.x, b.target.z - player.group.position.z))[0];
          if (!shelter) return null;
          return { target: shelter.target, name: t('sample.shoji.' + shelter.kind), verb: t('sample.shoji.hide'), reach: 1.25, run: () => {
            if (!active() || !run || localFailure() || currentRoom() !== room || !world.shelters.includes(shelter) || !reachable(shelter.target)) return;
            player.sitting.reset(); player.movement.resetPosture();
            if (!shelterAvailable(shelter)) return;
            hiding = { run, cover: requiresCover(shelter) ? shelter : null,
              path: requiresCover(shelter) ? [{ ...shelter.target }] : [{ ...shelter.target }, { ...shelter.position }] };
          } };
        }
      });
      context.register('interactable', 'which-shoji-ledger', {
        action() {
          const terminal = usableLedger();
          if (!terminal) return null;
          return { target: terminal.target, name: t('sample.shoji.ledger'), verb: t('sample.shoji.read'), reach: 1.4, dialog: true, run: () => openLedger() };
        }
      });
      // The hand goes to the pull of the nearer leaf.
      function nearHandle(door) {
        const at = player.group.position, point = new THREE.Vector3();
        const far = ({ handle }) => { handle.getWorldPosition(point); return Math.hypot(point.x - at.x, point.z - at.z); };
        return [...door.leaves].sort((a, b) => far(a) - far(b))[0].handle;
      }
      context.register('interactable', 'which-shoji-door', {
        action() {
          if (!active() || !run || localFailure() || occupiedShelter()) return null;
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
            run: () => reachFor(nearHandle(door), 'reach', () => {
              if (!active() || !run || door.open || currentRoom() !== door.room ||
                  !world.doors.includes(door) || !canReachDoor(player.group.position, door)) return;
              if (requestAction('door', door.room, door.index)) return;
              const result = run.select(door.room, door.index, 'local', partyPeers().length > 0);
              if (!result) return;
              if (result === 'locked') { showToast(t('sample.shoji.locked')); return; }
              door.open = true;
              sound.play('shoji-slide', .7, stage.hear(door.target), door.target);
              if (result === 'wrong') {
                door.timeout = chapterAt(door.room).wrongSeconds;
                if (run.penalty === 'fright') stamina.fright();
                playSound('empty'); showToast(t('sample.shoji.penalty.' + run.penalty));
              } else if (result === 'seal') {
                door.confirmed = true; playSound('key');
                showToast(t('sample.shoji.seal', { count: kanjiNumber(run.sequenceStep(room)), total: kanjiNumber(run.plan[room].order.length) }));
              } else world.markProgress(run.next, run.firstDoor);
            })
          };
        }
      });
      let remotes = [];
      const remoteMotion = new Map();
      const companion = context.plugin('ai-companion', { optional: true });
      let aiId = null;
      const partyId = id => id === mp.hostId() || authority() && id === mp.selfId() ? 'local' : id;
      const partyPeers = () => {
        const peers = remotes.filter(peer => peer.action?.room === SHOJI_ROOM && world.contains(peer.position) && peer.id !== companion?.id);
        const actor = companion?.actor();
        if (actor?.action?.room === SHOJI_ROOM && world.contains(actor.position)) peers.push(actor);
        else if (authority() && aiId && companion?.isEnabled()) peers.push({ id: aiId, position: null });
        return peers;
      };
      function shelterAvailable(spot, id) {
        return !requiresCover(spot) || (occupiedShelter() !== spot &&
          (!id || hiding?.cover !== spot && hiding?.exit !== spot) &&
          !partyPeers().some(peer => peer.id !== id && !run?.failureFor(partyId(peer.id)) && (peer.action?.shojiCovered === true && world.coveredShelterAt(spot.room, peer.position) === spot ||
            (spot.kind === 'closet' && Number.isFinite(peer.action?.shojiClosetOpen) || ['futon', 'table'].includes(spot.kind) && peer.action?.shojiFabric) && peer.position && Math.hypot(peer.position.x - spot.position.x, peer.position.z - spot.position.z) < 1.6)));
      }
      if (companion) context.register('ai-game', SHOJI_ROOM, createShojiCompanion({
        session: () => active() && authority() ? run : null,
        world,
        paused: () => context.ui.modal.isOpen(),
        join: id => { aiId = id; },
        leave: id => { aiId = null; remoteMotion.delete(id); },
        partyId,
        shelterAvailable,
        reachable: (position, target, reach) => shortApproach(position, target, reach) && clearApproach(position, target, world.colliders()),
        // A wall-mounted clue can be seen even though a body cannot walk to it.
        visible: (position, target, range) => shortApproach(position, target, range) && clearApproach(position, target, world.colliders(), 0),
        act: (id, kind, room, index, actor) => hostAct(id, { kind, room, index, seed: run.seed, start: run.start }, actor)
      }));
      const localFailure = () => run?.failureFor(inventoryId()) ?? run?.failure;
      hooks.on('multiplayer:remotes', list => { remotes = list; });
      const spectatorTarget = () => partyPeers().find(peer => peer.position && !run?.failureFor(partyId(peer.id)));
      const spectating = () => active() && Boolean(localFailure() && !run?.failure && !run?.complete && spectatorTarget());
      const horrorPhase = () => shojiHorrorPhase(run, Boolean(localFailure() && !spectating()));
      const visualFearPhase = () => {
        if (!active() || !run || spectating()) return 'safe';
        const room = currentRoom();
        return shojiFearPhase(run, room, Boolean(localFailure()), world.doors.some(door => door.room === room && door.timeout > 0) || Boolean(run.plan[room]?.unease && run.isDimmed(room)));
      };
      const fear = () => fearLevel(visualFearPhase());
      hooks.filter('player:pose-context', pose => active() ? { ...pose, ...fearPose(fear()), ...fabricPose(hiding?.fabricFrame) } : pose);
      hooks.filter('multiplayer:action', action => active()
        ? { ...action, shojiCovered: Boolean(occupiedShelter()), shojiLanternHeld: Boolean(run?.lanternHeld(inventoryId())), shojiClosetOpen: hiding?.closetFrame?.open, shojiFabric: hiding?.fabricFrame, ...fearAction(fear(), player.controller.eyes.time) } : action);
      hooks.filter('multiplayer:send-action', sendPotAction);
      hooks.filter('multiplayer:receive-action', receivePotAction);
      const cleanFabric = frame => frame && ['travel', 'bend', 'prone', 'recline', 'open', 'settled'].every(key => Number.isFinite(frame[key]))
        ? Object.fromEntries(['travel', 'bend', 'prone', 'recline', 'open', 'settled'].map(key => [key, THREE.MathUtils.clamp(frame[key], 0, 1)])) : undefined;
      hooks.filter('multiplayer:receive-action', (action, raw) => ({ ...action, shojiCovered: raw.shojiCovered === true, shojiLanternHeld: raw.shojiLanternHeld === true, shojiFabric: cleanFabric(raw.shojiFabric), shojiClosetOpen: typeof raw.shojiClosetOpen === 'number' && Number.isFinite(raw.shojiClosetOpen) ? THREE.MathUtils.clamp(raw.shojiClosetOpen, 0, 1) : undefined }));
      hooks.guard('multiplayer:remote-visible', peer => peer.action?.room !== SHOJI_ROOM || !peer.action.shojiCovered ||
        !world.coveredShelterAt(world.roomAt(peer.position), peer.position));
      hooks.filter('player:remote-pose-context', (pose, action) => action.room === SHOJI_ROOM
        ? { ...pose, tremor: fearPose(action.hotelFear || 0).tremor, ...fabricPose(action.shojiFabric) } : pose);
      hooks.filter('render:rate', rate => active() && (fear() || companion?.actor()?.action?.hotelFear)
        ? Math.max(rate, 60) : rate);
      hooks.guard('view:avatar', () => !spectating() && !occupiedShelter());
      hooks.guard('view:arms', () => !spectating() && !occupiedShelter());
      const orbitHead = new THREE.Vector3();
      hooks.filter('view:override', overridden => {
        if (overridden || !active() || player.view.isBodyFraming()) return overridden;
        const shelter = occupiedShelter();
        if (shelter && player.firstPerson() && !player.photo.state.active) {
          const { x, z } = player.group.position;
          const { yaw, pitch } = player.view.state;
          const height = shelter.kind === 'closet' ? 1.15 : shelter.kind === 'table' ? .18 : .22;
          camera.position.set(x, height, z);
          camera.lookAt(x + Math.sin(yaw) * Math.cos(pitch), height + Math.sin(pitch), z + Math.cos(yaw) * Math.cos(pitch));
          return true;
        }
        if (spectating()) {
          const target = spectatorTarget();
          if (!target) return overridden;
          spectator.follow(target);
          return true;
        }
        if (player.photo.state.active || ledger.active() || player.view.state.mode !== 3) return overridden;
        const height = player.avatar.height * (1 - .7 * player.movement.state.proneBlend);
        orbitHead.copy(player.group.position);
        orbitHead.y += height * .88;
        // Match Night Hotel: orbit outside the room, then cut away obstructing geometry.
        player.view.update({ head: orbitHead, baseY: player.group.position.y, height, clamp: pos => { pos.y = Math.max(.18, pos.y); } });
        return true;
      });
      const roomCamera = createRoomCamera(), doorCamera = createDoorCamera();
      let cameraDt = 0;
      hooks.on('player:before-update', dt => { cameraDt = dt; shakeClock += Math.min(.1, dt); }, { active });
      // A small render-only roll adds nearby physical impact without changing
      // the saved view or aim. No camera shake in reduced motion, photos or XR.
      const originalRotation = new THREE.Quaternion();
      hooks.filter('render:frame', (draw, renderCamera) => () => {
        if (!active() || !run || reducedMotion.matches || ledger.active() || context.ui.modal.isOpen() ||
            player.photo.state.active || context.render.renderer.xr?.isPresenting || (localFailure() && !spectating())) return draw();
        const watched = spectating() ? spectatorTarget() : null;
        const strength = shojiVibration(run.encounter, watched ? world.roomAt(watched.position) : currentRoom());
        if (!strength || !renderCamera?.quaternion) return draw();
        originalRotation.copy(renderCamera.quaternion);
        renderCamera.rotateZ(Math.sin(shakeClock * 23) * .012 * strength);
        try { return draw(); } finally { renderCamera.quaternion.copy(originalRotation); }
      });
      hooks.on('player:render', () => {
        if (!active()) { roomCamera.reset(); doorCamera.reset(); return; }
        const watched = spectating() ? spectatorTarget() : null;
        const mode = player.view.state.mode, photo = player.photo.state.active;
        const at = watched?.position ?? player.group.position;
        const height = watched ? watched.avatarHeight ?? player.avatar.height : player.avatar.height * (1 - .7 * player.movement.state.proneBlend);
        const head = { x: at.x, y: at.y + height * .88, z: at.z };
        // From behind, walls and the ceiling are cut away as in the hotel; the view from the front stays in the room.
        const cut = !ledger.active() && (mode === 3 || Boolean(watched)), rooms = world.cutawayRooms();
        let pulling = false;
        if (cut && !photo) {
          pulling = doorCamera.update(rooms, camera.position, head, cameraDt);
          if (keepCameraOutsideFurniture(rooms, camera.position)) camera.lookAt(at.x, at.y + height * .72, at.z);
        } else doorCamera.reset();
        updateCutaway(rooms, camera.position, at, height, cut, pulling);
        if (mode === 2 && !watched && !photo && !ledger.active()) roomCamera.update(camera.position, head, { ...world.roomBounds(currentRoom(), at), maxY: 2.55 }, cameraDt);
        else roomCamera.reset();
      }, { active });
      function requestAction(kind, room, index = 0) {
        if (authority()) return false;
        if (run && !localFailure()) send('act', { kind, room, index, seed: run.seed, start: run.start });
        return true;
      }
      function toggleLantern() {
        if (!active() || !run || localFailure() || run.complete || occupiedShelter() || hiding || pending || context.ui.modal.isOpen()) return;
        if (requestAction('lantern', currentRoom())) return;
        if (run.toggleLantern('local')) { playSound('switch', .35); publish(); }
      }
      // The shared configurable command dispatches here only outside Night Hotel.
      hooks.on('hotel:light-command', toggleLantern);
      function hostAct(id, data, actor = null) {
        if (!run || run.failure || run.failureFor(id) || !data || data.seed !== run.seed || data.start !== run.start || !Number.isInteger(data.room) || !Number.isInteger(data.index)) return;
        const remote = actor ?? remotes.find(p => p.id === id && p.action?.room === SHOJI_ROOM);
        if (!remote?.position) return;
        const { kind, room, index } = data;
        if (!['discard', 'use', 'door', 'search', 'openContainer', 'break', 'charm', 'lamp', 'lantern'].includes(kind) || index < 0) return;
        if (world.roomAt(remote.position) !== room) return;
        if (kind === 'lantern') {
          if (remote.action?.shojiCovered && world.coveredShelterAt(room, remote.position)) return false;
          const changed = run.toggleLantern(id);
          if (changed && mp.selfId()) publish();
          return changed;
        }
        if (kind === 'discard' || kind === 'use') {
          const item = run.inventoryFor(id)[index];
          if (kind === 'use' && item === 'lantern' && remote.action?.shojiCovered &&
              world.coveredShelterAt(room, remote.position)) return false;
          const changed = kind === 'discard' ? run.discardItem(index, id) : run.useItem(index, () => true, id, room);
          if (changed) {
            if (kind === 'use') send(item === 'herb' ? 'recover' : item === 'lantern' ? 'lantern' : 'repel', { to: id, seed: run.seed, start: run.start });
            publish();
          }
          return changed;
        }
        if (!run.canInteractRoom(room)) return;
        if (kind === 'door' && room !== run.next) return;
        const targets = { door: world.doors, search: world.chests, openContainer: world.chests, break: world.chests, charm: world.charms, lamp: world.lamps };
        const target = targets[kind]?.find(o => o.room === room && (kind === 'door' ? o.index === index : (['search', 'openContainer', 'break'].includes(kind)) ? o.slot === index : true));
        if (!target || !shortApproach(remote.position, target.target, 1.65) ||
            kind === 'door' && !clearApproach(remote.position, target.target, world.colliders())) return;
        let changed;
        if (kind === 'door') {
          if (target.open) return;
          const result = run.select(room, index, id, true);
          if (!result || result === 'locked') return;
          changed = true;
          target.open = true;
          sound.play('shoji-slide', .7, stage.hear(target.target), target.target);
          if (result === 'wrong') target.timeout = chapterAt(room).wrongSeconds;
          else if (result === 'seal') target.confirmed = true;
          else world.markProgress(run.next, run.firstDoor);
        } else if (kind === 'break' || kind === 'openContainer' || kind === 'search') {
          if (searchInteraction(run, target) !== kind) return false;
          if (kind === 'break') changed = run.breakPot(room, index, id);
          else if (kind === 'openContainer') changed = Boolean(run.openContainer(room, index, id));
          else {
            const result = run.search(room, index, id, isContainer(target));
            changed = Boolean(result && result !== 'full');
            if (result === 'glowstick' && mp.members().includes(id)) send('glowstick', { to: id, seed: run.seed, start: run.start });
          }
        }
        else if (kind === 'charm') changed = run.collectCharm(room, id);
        else if (kind === 'lamp') changed = run.restoreLight(room);
        if (changed && mp.selfId()) publish();
        return changed;
      }
      hooks.on('multiplayer:event', (name, data, { id }) => {
        if (!active()) return;
        if (disconnectedGuest && mp.selfId() && id === mp.hostId()) disconnectedGuest = false;
        if (authority()) {
          if (name === 'which-shoji:act' && mp.members().includes(id)) hostAct(id, data);
          if (name === 'which-shoji:join' && mp.members().includes(id) && run) publish();
          return;
        }
        if (id === mp.hostId() && name === 'which-shoji:glowstick' && data?.to === mp.selfId() && run && data.seed === run.seed && data.start === run.start) {
          if (!localFailure()) showToast(t('sample.shoji.glowstickFound')); return;
        }
        if (id === mp.hostId() && name === 'which-shoji:lantern' && data?.to === mp.selfId() && run && data.seed === run.seed && data.start === run.start) {
          if (!localFailure()) { playSound('key'); showToast(t('sample.shoji.lanternUsed')); } return;
        }
        if (id === mp.hostId() && name === 'which-shoji:repel' && data?.to === mp.selfId() && run && data.seed === run.seed && data.start === run.start) {
          if (!localFailure()) { playSound('key'); showToast(t('sample.shoji.talismanUsed')); } return;
        }
        if (id === mp.hostId() && name === 'which-shoji:recover' && data?.to === mp.selfId() && run && data.seed === run.seed && data.start === run.start) {
          if (!localFailure()) { stamina.recover(40); playSound('pickup'); } return;
        }
        if (id === mp.hostId() && name === 'which-shoji:state' && states.accept(data, id, receiveState)) silence = 0;
      });
      function receiveState(state) {
        if (!state || !Number.isInteger(state.seed) || !Number.isInteger(state.start) || !HORROR_DIFFICULTIES.includes(state.difficulty)) return false;
        if (!run || run.seed !== state.seed || run.start !== state.start || run.difficulty !== state.difficulty) {
          const candidate = createShojiRun(state.seed, state.start, state.difficulty);
          if (!candidate.applySnapshot(state)) return false;
          startRun(state.seed, state.start, state.difficulty);
          placePlayer(Math.min(ROOM_COUNT - 1, state.next));
        }
        const wasDead = Boolean(localFailure());
        if (!run.applySnapshot(state)) return false;
        if (wasDead && !localFailure()) {
          placePlayer(Math.min(ROOM_COUNT - 1, run.checkpoint));
          stamina.reset(); failureClock = 0; resultShown = false;
          if (context.ui.dialog.isDialogOpen('which-shoji-result')) context.ui.dialog.closeDialog();
        }
        world.markProgress(run.next, run.firstDoor);
        return true;
      }
      hooks.on('multiplayer:leave', () => {
        if (active() && run && states.host() && !mp.isHost()) disconnectedGuest = true;
        remotes = []; remoteMotion.clear(); states.reset(); silence = 0;
      });
      const needsFrame = () => Boolean(
        outer()?.moving() || active() && (
          pending || hiding || world.entrance()?.moving() || world.doorsMoving() || ledger.active() ||
          (run && (!run.complete && !run.failure || !resultShown))
        )
      );
      hooks.on('frame', dt => {
        outer()?.update(dt); world.entrance()?.update(dt); updateReach(dt);
        if (!active()) { disconnectedGuest = false; aiId = null; remoteMotion.clear(); atmosphere.leave(); }
        else atmosphere.enter();
        if (mp.selfId() && !mp.isHost()) lastGuestId = mp.selfId();
        if (active() && !authority() && mp.selfId()) {
          silence += Math.min(.25, Math.max(0, dt));
          if (silence >= 2) { silence = 0; send('join', {}); }
        }
        const playing = active() && Boolean(run);
        fearExpression.setBreathing(playing && player.emote.id === EXHAUSTION_ACTION);
        if (playing !== touchActive) {
          touchActive = playing;
          document.body.classList.toggle('which-shoji-active', playing);
          if (playing) touchUi.enter(); else { touchUi.leave(); sound.stop(); fearExpression.set(false); }
        }
        if (playing) touchUi.update(Boolean(localFailure()), Boolean(localFailure() || run.complete));
        gameHud.hidden = !playing;
        if (!playing || !localFailure() || spectating()) renderFailureFrame(gameHud, curtain, null);
        progress.hidden = !playing;
        if (!playing) { glowLight.visible = false; heldLantern.visible = false; for (const model of remoteLanterns.values()) model.visible = false; curtain.hidden = true; if (ledger.active()) ledger.close({ instant: true }); return; }
        if (run.next !== 0 && ledger.active()) ledger.close({ instant: true });
        const room = currentRoom(), pos = player.group.position;
        const speed = previousPosition ? Math.hypot(pos.x - previousPosition.x, pos.y - previousPosition.y, pos.z - previousPosition.z) / Math.max(.001, dt) : 0;
        previousPosition = { x: pos.x, y: pos.y, z: pos.z };
        const localCovered = Boolean(occupiedShelter());
        const hidden = world.isHidden(room, pos, localCovered);
        const step = Math.min(.1, Math.max(0, dt));
        const peers = partyPeers();
        const members = [...peers, { id: inventoryId(), position: pos, action: { shojiCovered: localCovered, shojiLanternHeld: Boolean(run.lanternHeld(inventoryId())) } }];
        const cooperative = peers.length > 0;
        if (authority() && cooperative) updateShojiParty(run, members, remoteMotion, step, world.isHidden, world);
        const previousCheckpoint = run.checkpoint;
        const living = members.filter(peer => peer.position && !run.failureFor(peer.id));
        if (authority() && !run.failure && run.failureFor('local') && !living.length) run.failParty(run.encounter?.kind ?? 'chase');
        // Progress and checkpoints follow the foremost living party member, not a dead host.
        const rank = position => { const index = world.roomAt(position); return index < 0 ? -1 : index + Math.max(0, Math.min(.999, world.progress(index, position))); };
        const leader = cooperative ? living.reduce((front, peer) => !front || rank(peer.position) > rank(front) ? peer.position : front, null) ?? pos : pos;
        const leaderRoom = Math.max(0, world.roomAt(leader));
        if (authority()) run.tick(step, { cooperative, room: leaderRoom, rear: Math.min(leaderRoom, ...living.map(peer => world.roomAt(peer.position)).filter(index => index >= 0)), speed, hidden, progress: world.progress(leaderRoom, leader) });
        if (authority() && run.checkpoint !== previousCheckpoint) {
          if (run.revive('local')) {
            placePlayer(run.checkpoint); stamina.reset(); failureClock = 0; resultShown = false;
            if (context.ui.dialog.isDialogOpen('which-shoji-result')) context.ui.dialog.closeDialog();
          }
          for (const peer of peers) run.revive(peer.id);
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
          if (syncClock >= .25) { syncClock = 0; publish(); }
        }
        const cameraRoom = spectating() ? Math.max(0, world.roomAt(spectatorTarget().position)) : room;
        const { ambient } = shojiLighting(run, cameraRoom, reducedMotion.matches);
        atmosphere.setAmbient(ambient);
        const occupiedRooms = peers.filter(peer => peer.position && !run.failureFor(partyId(peer.id))).map(peer => world.roomAt(peer.position));
        const concealed = members.filter(peer => peer.position && peer.action?.shojiCovered === true && !run.failureFor(partyId(peer.id))).map(peer => peer.position);

        const lightSources = members.flatMap(peer => {
          if (!peer.position || world.roomAt(peer.position) !== cameraRoom || peer.action?.shojiCovered || !run.lanternHeld(partyId(peer.id)) || run.failureFor(partyId(peer.id))) return [];
          const seconds = run.lanternFor(partyId(peer.id));
          return seconds > 0 ? [{ position: peer.position, seconds }] : [];
        }).sort((a, b) => Math.hypot(a.position.x - camera.position.x, a.position.z - camera.position.z) -
          Math.hypot(b.position.x - camera.position.x, b.position.z - camera.position.z));
        const glowSource = members.filter(peer => peer.position && world.roomAt(peer.position) === cameraRoom &&
          !peer.action?.shojiCovered && run.glowFor(partyId(peer.id)) > 0)
          .sort((a, b) => Math.hypot(a.position.x - camera.position.x, a.position.z - camera.position.z) -
            Math.hypot(b.position.x - camera.position.x, b.position.z - camera.position.z))[0];
        glowLight.visible = Boolean(glowSource);
        if (glowSource) {
          const { x, y, z } = glowSource.position;
          glowLight.position.set(x, y + .8, z);
          glowLight.intensity = glowIntensity(run.glowFor(partyId(glowSource.id)));
        }
        // All clients observe the same authoritative search transition, including AI searches.
        // Newly streamed rooms establish a baseline without replaying old sounds.
        for (const chest of world.chests) {
          const opened = run.containerOpened(chest.room, chest.slot);
          if (opened && chest.soundOpened === false && isContainer(chest)) {
            sound.play(`shoji-search-${chest.kind ?? 'chest'}`, .45, undefined, chest.target);
          }
          chest.soundOpened = opened;
          const taken = run.searched(chest.room, chest.slot);
          if (taken && chest.soundTaken === false && (chest.contents?.visible || chest.loose?.visible)) {
            sound.play(chest.soundItem === 'glowstick' ? 'glow-stick' : 'pickup', .55, undefined, chest.target);
          }
          chest.soundTaken = taken;
          chest.soundItem = isContainer(chest) ? run.revealedItem(chest.room, chest.slot) : run.visibleSupply(chest.room, chest.slot);
        }
        const closetTransitions = [];
        if (hiding?.fabricFrame && !localFailure()) closetTransitions.push({ shelter: hiding.cover ?? hiding.exit, ...hiding.fabricFrame });
        if (hiding?.closetFrame && !localFailure()) closetTransitions.push({ shelter: hiding.cover ?? hiding.exit, open: hiding.closetFrame.open });
        for (const peer of peers) {
          if (!peer.position || run.failureFor(partyId(peer.id))) continue;
          if (peer.action?.shojiFabric) {
            const spot = world.shelters.filter(s => (s.kind === 'futon' || s.kind === 'table') && s.room === world.roomAt(peer.position))
              .sort((a, b) => Math.hypot(a.position.x - peer.position.x, a.position.z - peer.position.z) -
                Math.hypot(b.position.x - peer.position.x, b.position.z - peer.position.z))[0];
            if (spot && Math.hypot(spot.position.x - peer.position.x, spot.position.z - peer.position.z) < 1.6 &&
                !closetTransitions.some(item => item.shelter === spot)) closetTransitions.push({ shelter: spot, ...peer.action.shojiFabric });
          }
          if (!Number.isFinite(peer.action?.shojiClosetOpen)) continue;
          const spot = world.shelters.find(s => s.kind === 'closet' && s.room === world.roomAt(peer.position) &&
            Math.hypot(s.position.x - peer.position.x, s.position.z - peer.position.z) < 1.6);
          if (spot && !closetTransitions.some(item => item.shelter === spot)) closetTransitions.push({ shelter: spot, open: THREE.MathUtils.clamp(peer.action.shojiClosetOpen, 0, 1) });
        }
        const heldHere = run.lanternHeld(inventoryId()) && !localCovered && !localFailure();
        heldLantern.visible = heldHere;
        if (heldHere) {
          const hand = player.poseContext().rig?.rightHand;
          const yaw = player.firstPerson() ? player.view.state.yaw : player.group.rotation.y;
          if (hand?.isObject3D) hand.getWorldPosition(lanternHand);
          else lanternHand.set(pos.x - Math.cos(yaw) * .24 + Math.sin(yaw) * .42, pos.y + 1.05, pos.z + Math.sin(yaw) * .24 + Math.cos(yaw) * .42);
          heldLantern.position.copy(lanternHand); heldLantern.rotation.set(0, yaw, 0);
        }
        const seenLanterns = new Set();
        for (const peer of peers) {
          const held = run.lanternHeld(partyId(peer.id)) && !peer.action?.shojiCovered && !run.failureFor(partyId(peer.id));
          if (!held || !peer.position) continue;
          seenLanterns.add(peer.id);
          let model = remoteLanterns.get(peer.id);
          if (!model) { model = lanternModel(); scene.add(model); remoteLanterns.set(peer.id, model); }
          const yaw = peer.heading ?? 0;
          if (peer.rightHand?.isObject3D) peer.rightHand.getWorldPosition(lanternHand);
          else lanternHand.set(peer.position.x - Math.cos(yaw) * .24 + Math.sin(yaw) * .42,
            peer.position.y + (peer.avatarHeight ?? 1.7) * .65,
            peer.position.z + Math.sin(yaw) * .24 + Math.cos(yaw) * .42);
          model.position.copy(lanternHand); model.rotation.set(0, yaw, 0); model.visible = true;
        }
        for (const [id, model] of remoteLanterns) if (!seenLanterns.has(id)) model.visible = false;
        world.update(dt, camera, cameraRoom, reducedMotion.matches, run, occupiedRooms, concealed, lightSources, closetTransitions);
        for (const chest of world.chests) if (chest.pot?.justImpacted) sound.play('shoji-pot-smash', .75, undefined, chest.target);
        const vibration = shojiVibration(run.encounter, cameraRoom);
        rattleClock = Math.max(0, rattleClock - step);
        if (vibration > .28 && rattleClock === 0) {
          const at = world.doors.find(door => door.room === cameraRoom)?.target ?? world.spawn(cameraRoom);
          sound.play('shelf-rattle', .25 + .25 * vibration, undefined, at);
          rattleClock = .85;
        }
        const e = run.encounter;
        if (run.plan[cameraRoom]?.unease && run.isDimmed(cameraRoom) && lastUnease !== cameraRoom) {
          lastUnease = cameraRoom;
          sound.play('distant-creak-2', .35, undefined, world.spawn(cameraRoom));
        }
        const phase = horrorPhase(), level = fear();
        fearExpression.set(level > 0, level, visualFearPhase());
        fearExpression.update(step);
        // The music follows the run, not the player: opening a door moves it on.
        sound.update(step, { phase, room: run.next + 1, hidden: spectating() ? Boolean(spectatorTarget()?.action?.shojiCovered) : hidden, chaseTime: e?.time }, name => sound.play(name, .22));
        gameHud.dataset.phase = localFailure() && !spectating() ? 'failed' : e?.phase === 'gap' ? 'rebound' : e?.kind === 'chase' && e.phase === 'warning' ? 'chase-intro' : e?.phase || 'playing';
        gameHud.dataset.hidden = String(spectating() ? Boolean(spectatorTarget()?.action?.shojiCovered) : hidden);
        gameHud.dataset.covered = String(!spectating() && localCovered && player.firstPerson());
        gameHud.dataset.coverKind = spectating() ? '' : occupiedShelter()?.kind ?? '';
        // A chase spans multiple rooms; its opening cue belongs to the encounter, not each door.
        const cue = e?.kind === 'chase' && e.phase === 'chase' ? 'chase' : e ? e.room + ':' + e.phase + ':' + e.pass : '';
        if (cue !== lastCue) {
          if (e?.kind === 'chase' && e.phase === 'chase') sound.play('chaser-rise', .85);
          else if (e && ['warning', 'gap'].includes(e.phase)) sound.play(threatWarningSound(e.kind), .7);
          else if (e?.phase === 'passing') sound.play('presence', .55);
          lastCue = cue;
        }
        if (localFailure() && !spectating()) {
          if (!failureClock) playSound('failure', .8);
          failureClock += step;
          const frame = failureFrame(failureClock, reducedMotion.matches);
          renderFailureFrame(gameHud, curtain, frame);
          if (frame.ready && !resultShown) resultShown = openResult();
        }
        if (run.complete && !resultShown) resultShown = openResult();
        drawItems();
        const displayRoom = spectating() ? cameraRoom : room;
        const label = roomKanji(Math.min(displayRoom, ROOM_COUNT - 1));
        if (roomName.textContent !== label) {
          roomName.textContent = label;
          progressNumber.setAttribute('aria-label', roomNumber(Math.min(displayRoom, ROOM_COUNT - 1)) + ' / ' + ROOM_COUNT);
        }
        const plan = run.plan[room];
        const objective = !plan ? t('sample.shoji.exit') : run.isBlackout(room) ? t('sample.shoji.objective.blackout') :
          plan.mode === 'puzzle' ? t('sample.shoji.rule.' + plan.rule, { count: kanjiNumber(run.sequenceStep(room)), total: kanjiNumber(plan.order.length) }) :
          plan.mode === 'key' && !run.hasKey(room) ? t('sample.shoji.objective.key') : room < INTRO_ROOMS ? t('sample.shoji.objective.passage') : '';
        const detail = spectating() ? t('hotel.spectating') : localFailure() ? t('sample.shoji.failed') : e ?
          t('sample.shoji.encounter.' + e.kind + '.' + e.phase, { time: Math.ceil(e.duration - e.time) }) +
          (e.kind === 'chase' && world.lowClearance(pos, 1.35) ? ' · ' + t('sample.shoji.crouch') : '') : objective;
        progress.classList.toggle('danger', !spectating() && Boolean(e || localFailure()));
        const urgent = !spectating() && Boolean(e || localFailure());
        const lantern = run.lanternFor(inventoryId());
        const hint = !spectating() && localCovered && !urgent ? t('sample.shoji.shelterExit') : detail;
        instruction([hint, !spectating() && !urgent && lantern > 0 ? t('sample.shoji.lanternTime', { time: Math.ceil(lantern) }) : ''].filter(Boolean).join(' · '), urgent || spectating(), urgent);
        const glowSeconds = run.glowFor(inventoryId());
        glowEffect.hidden = !glowSeconds || spectating();
        const glowLabel = glowSeconds ? t('sample.shoji.glowstickTime', { time: Math.ceil(glowSeconds) }) : '';
        if (glowEffect.textContent !== glowLabel) glowEffect.textContent = glowLabel;
        const lanternSeconds = run.lanternFor(inventoryId());
        const items = run.inventoryFor(inventoryId()).map(code => ({ id: code, label: t('sample.shoji.' + code), image: images[code] }));
        if (lanternSeconds > 0) items.unshift({ id: 'active-lantern', label: t('sample.shoji.lantern'), image: images.lantern, charge: 100 * lanternSeconds / LANTERN_SECONDS });
        if (keyShown()) items.unshift({ id: 'key', label: t('sample.shoji.keyCarried'), image: images.key });
        slots.nodes.forEach((_, i) => slots.set(i, items[i] ?? null, { active: items[i]?.id === 'active-lantern' && run.lanternHeld(inventoryId()), disabled: Boolean(localFailure() || run.complete) }));
        staminaMeter.update(stamina, run.difficulty === 'hard' && !localFailure() && !run.complete);
        if (!localFailure() && room !== lastSaved && room <= run.next && shojiCheckpoints(run.difficulty).includes(room + 1)) {
          lastSaved = room;
          try { if (checkpointsFor(run.difficulty).save(window.localStorage, room + 1, run.seed)) showToast(t('sample.shoji.saved')); } catch { /* Storage may be unavailable. */ }
        }
      }, { active });
      context.onDispose(() => {
        if (touchActive) touchUi.leave();
        atmosphere.leave();
        document.body.classList.remove('which-shoji-active');
        fearExpression.setBreathing(false);
        fearExpression.set(false);
        slots.dispose();
        inward(); back(); finish();
        sound.dispose(); ledger.dispose(); gameHud.remove(); world.dispose();
        const disposeLantern = model => {
          model.traverse(node => { node.geometry?.dispose(); if (Array.isArray(node.material)) node.material.forEach(material => material.dispose()); else node.material?.dispose(); });
          model.removeFromParent();
        };
        glowLight.removeFromParent(); glowLight.dispose();
        disposeLantern(heldLantern);
        for (const model of remoteLanterns.values()) disposeLantern(model);
        remoteLanterns.clear();
      }, { active: needsFrame });
      return { visitFirstRoom, leave: leaveNow };
    }
  };
}
