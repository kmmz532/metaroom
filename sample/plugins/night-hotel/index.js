import * as THREE from 'three';
import { createRun, doorNumber, planRoom, ROOM_COUNT, validSnapshot, doorIsOpen, openedDrawers, roomPositions, firstRoom } from './game.js';
import { createDoor, createHotelRoom, createPalette, disposeHotel } from './hotel.js';
import { createHotelSound } from './sound.js';
import { createHotelLights } from './render.js';
import './style.css';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

export const lang = { ja_jp, en_us };

const TOPIC = 'night-hotel';
const terminal = (phase) => phase === 'failed' || phase === 'complete';
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const seed = () => crypto.getRandomValues(new Uint32Array(1))[0];

export default function nightHotel({ roomGroup, entrance = { x: 3, z: -3.86 }, returnPosition = { x: 3, z: -2.5 } }) {
  return {
    id: TOPIC,
    requires: ['portal', 'audio', 'multiplayer'],
    setup(context) {
      const { scene, player, hooks, t, camera } = context;
      const portal = context.plugin('portal');
      const mp = context.plugin('multiplayer');
      const sound = createHotelSound(context.plugin('audio'));
      const gate = createDoor(roomGroup, createPalette(), { ...entrance, label: 'HOTEL' });
      const actor = player.group;
      const self = () => mp.selfId() ?? 'local';
      const authority = () => !mp.selfId() || mp.isHost();
      const send = (kind, data) => hooks.emit('multiplayer:send', `${TOPIC}:${kind}`, data);
      let run = null;
      let snapshot = null;
      let requested = false;
      let serial = 0;
      let lastSerial = -1;
      let rooms = [];
      let builtSeed = null;
      let localRoom = null;
      let localHidden = false;
      let savedView = false;
      let collisionKey = '';
      let collisionBoxes = [];
      let areaKey = '';
      let areaRooms = [];
      const hotelLights = createHotelLights(scene);
      let savedBackground = null;
      let savedFog = null;
      let lastPhase = '';
      let lastMasks = new Map();
      let lastKey = false;
      let clock = 0;
      let ambient = 0;
      let networkClock = 0;
      let heartbeat = 0;
      let battery = 100;
      let flashlightOn = false;
      const collected = new Set();
      let remotes = [];
      const hemispheres = scene.children.filter((node) => node.isHemisphereLight).map((node) => [node, node.intensity]);
      const background = new THREE.Color(0x100c0b);
      const fog = new THREE.FogExp2(0x100c0b, 0.065);
      const flashlight = new THREE.SpotLight(0xfff0cd, 22, 12, 0.38, 0.7, 1.7);
      flashlight.visible = false;
      scene.add(flashlight, flashlight.target);
      const direction = new THREE.Vector3();

      const hud = document.createElement('section');
      hud.className = 'night-hotel-hud';
      hud.hidden = true;
      hud.innerHTML = '<div class="night-hotel-vignette"></div><div class="night-hotel-panel"><small>NIGHT HOTEL</small><strong></strong><div class="night-hotel-meta"></div><div class="night-hotel-progress"><i></i></div><p aria-live="polite"></p><div class="night-hotel-controls"><button type="button" data-light></button><button type="button" data-retry></button><button type="button" data-exit></button></div></div>';
      const title = hud.querySelector('strong');
      const meta = hud.querySelector('.night-hotel-meta');
      const progress = hud.querySelector('.night-hotel-progress i');
      const hint = hud.querySelector('p');
      const light = hud.querySelector('[data-light]');
      const retry = hud.querySelector('[data-retry]');
      const exit = hud.querySelector('[data-exit]');
      retry.textContent = t('hotel.retry');
      exit.textContent = t('hotel.exit');
      document.body.append(hud);
      for (const button of [light, retry, exit]) button.addEventListener('pointerdown', (e) => e.stopPropagation());

      const inHotel = () => localRoom !== null && portal.area() === 'night-hotel';
      function playAt(name, target, gain = 0.7) {
        const dx = target.x - actor.position.x;
        const dz = target.z - actor.position.z;
        const yaw = player.view.state.yaw;
        const dist = Math.hypot(dx, dz);
        const pan = THREE.MathUtils.clamp((-Math.cos(yaw) * dx + Math.sin(yaw) * dz) / Math.max(1, dist), -0.85, 0.85);
        sound.play(name, gain, { gain: 1 / (1 + Math.pow(dist / 4, 1.6)), pan });
      }
      function position(at, yaw = Math.PI) {
        actor.position.set(at.x, 0, at.z);
        actor.rotation.y = yaw;
        player.view.setYaw(yaw);
        player.view.setPitch(0);
        Object.assign(player.movement.jump, { active: false, vy: 0, t: 0 });
      }
      function rebuild(value) {
        if (builtSeed === value && rooms.length) return;
        disposeHotel(rooms.map((room) => room.group));
        const palette = createPalette();
        const positions = roomPositions(value);
        rooms = Array.from({ length: ROOM_COUNT }, (_, i) => createHotelRoom(scene, palette, i + 1, planRoom(value, i + 1), positions[i]));
        builtSeed = value;
        collisionKey = '';
        areaKey = '';
        battery = 100;
        flashlightOn = false;
        collected.clear();
      }
      // One contiguous walkable area, with logical rooms selected by the actual position.
      // Every threshold owns a solid wall except the door opening.
      const HOTEL_AREA = 'night-hotel';
      function activeRooms() {
        if (!snapshot) return [];
        const key = `${builtSeed}:${snapshot.room}`;
        if (key !== areaKey) {
          areaKey = key;
          areaRooms = rooms.slice(firstRoom(snapshot.room) - 1, snapshot.room);
        }
        return areaRooms;
      }
      const threshold = (room, at, side) => {
        const z = side === 'front' ? room.bounds.minZ : room.bounds.maxZ;
        return { minX: at[0], maxX: at[1], minZ: z - 0.10, maxZ: z + 0.10 };
      };
      context.register('area', HOTEL_AREA, {
        get bounds() {
          const active = activeRooms();
          if (!active.length) return undefined;
          return { minX: active[0].bounds.minX, maxX: active[0].bounds.maxX,
            minZ: active.at(-1).bounds.minZ, maxZ: active[0].bounds.maxZ };
        },
        colliders: () => {
          const key = `${builtSeed}:${snapshot?.room}:${localHidden ? localRoom?.number : 0}`;
          if (collisionKey === key) return collisionBoxes;
          const boxes = [];
          for (const room of activeRooms()) {
            boxes.push(...room.colliders);
            if (!(localHidden && room === localRoom)) boxes.push(room.closetCollider);
            for (const side of ['front', 'rear']) {
              boxes.push(threshold(room, [room.bounds.minX, 39.42], side));
              boxes.push(threshold(room, [40.58, room.bounds.maxX], side));
            }
          }
          collisionKey = key;
          collisionBoxes = boxes;
          return collisionBoxes;
        }
      });
      function roomAt(z) {
        return activeRooms().find((room) => z >= room.bounds.minZ && z <= room.bounds.maxZ) ?? activeRooms().at(-1);
      }
      hooks.filter('area:visible', (visible, id) => visible || (id === HOTEL_AREA && inHotel()));
      function beginView() {
        if (savedView) return;
        savedView = true;
        savedBackground = scene.background;
        savedFog = scene.fog;
        if (player.photo.state.active) player.photo.toggle();
        for (const [lamp] of hemispheres) lamp.intensity = 0.32;
        scene.background = background;
        scene.fog = fog;
        hud.hidden = false;
      }
      function restoreView() {
        if (savedView) {
          for (const [lamp, intensity] of hemispheres) lamp.intensity = intensity;
          scene.background = savedBackground;
          scene.fog = savedFog;
          savedView = false;
        }
        flashlight.visible = false;
        flashlightOn = false;
        hotelLights.hide();
        for (const room of rooms) room.group.visible = false;
        localRoom = null;
        localHidden = false;
        hud.hidden = true;
      }
      function returnLobby() {
        if (localRoom) {
          sound.play('door-close', 0.55);
          portal.setArea('room');
          position(returnPosition, 0);
        }
        restoreView();
      }
      function apply(s) {
        snapshot = s;
        const member = s?.party.find(([id]) => id === self());
        if (!requested || !member) {
          returnLobby();
          return;
        }
        const fresh = builtSeed !== s.seed;
        rebuild(s.seed);
        beginView();
        const frontier = rooms[s.room - 1];
        const room = !localRoom || fresh ? frontier : roomAt(actor.position.z);
        if (!localRoom || fresh || portal.area() !== HOTEL_AREA) {
          localRoom = room;
          localHidden = false;
          portal.setArea(HOTEL_AREA);
          position(room.spawn);
          lastPhase = '';
          lastMasks = new Map();
          lastKey = false;
          clock = 0;
          ambient = 0;
        }
        if (actor.position.z > activeRooms()[0].bounds.maxZ) {
          localRoom = activeRooms()[0];
          position(localRoom.spawn);
        } else if (!localHidden) localRoom = roomAt(actor.position.z);
        if (localHidden !== member[1]) {
          localHidden = member[1];
          position(localHidden ? localRoom.hidePosition : localRoom.hideTarget, localRoom.hideYaw);
          sound.play(localHidden ? 'closet-close' : 'closet-open', 0.65);
        }
        // Opening is sounded once at the phase transition, not again on entering the next room.
        for (const candidate of activeRooms()) {
          const n = candidate.number;
          const mask = openedDrawers(s, n);
          const previous = lastMasks.get(n);
          if (previous !== undefined && previous !== mask && distance(actor.position, candidate.keyTarget) < 13) {
            playAt((mask & ~previous) ? 'drawer-open' : 'drawer-close', candidate.keyTarget, 0.85);
          }
          lastMasks.set(n, mask);
        }
        if (!lastKey && s.key) playAt('key', frontier.keyTarget, 0.8);
        lastKey = s.key;
        if (lastPhase !== s.phase) {
          lastPhase = s.phase;
          if (s.phase === 'warning' || s.phase === 'rebound') sound.play('warning', 0.55);
          if (s.phase === 'passing') sound.play(frontier.plan.threat === 'echo' ? 'echo' : 'rush', 0.65);
          if (s.phase === 'failed') sound.play('fail', 0.55);
          if (s.phase === 'complete') sound.play('win', 0.6);
          if (s.phase === 'opening') playAt('door-open', frontier.exit, 0.95);
        }
      }
      function publish() {
        if (!run) {
          send('state', { seq: ++serial, s: null });
          return;
        }
        const s = run.snapshot();
        apply(s);
        send('state', { seq: ++serial, s });
        networkClock = 0;
      }
      function begin() {
        if (portal.isUsing() || actor.position.y !== 0 || player.sitState.active || player.movement.isProne()) return;
        requested = true;
        if (authority()) {
          if (!run || terminal(run.state.phase)) run = createRun(seed(), self());
          else run.join(self());
          publish();
          sound.play('door-open', 0.8);
        } else if (mp.isConnected()) {
          send('join', {});
          context.showToast(t('hotel.joining'));
        } else {
          requested = false;
          context.showToast(t('hotel.connection'));
        }
      }
      function leave() {
        requested = false;
        if (authority()) {
          run = null;
          publish();
        } else send('leave', {});
        snapshot = null;
        returnLobby();
      }
      function restart() {
        if (!snapshot || !terminal(snapshot.phase)) return;
        if (authority() && run) {
          const party = run.state.party.map(([id]) => id);
          run = createRun(seed(), party[0]);
          for (const id of party.slice(1)) run.join(id);
          publish();
        } else send('retry', { seed: snapshot.seed });
      }
      function targetFor(room, kind, index) {
        if (kind === 'door') return room.exit;
        if (kind === 'hide') return room.hideTarget;
        if (kind === 'unhide') return room.hidePosition;
        if (kind === 'drawer' || kind === 'drawer-close') return room.drawers[index]?.target;
        if (kind === 'key') return room.drawers[room.plan.keyDrawer]?.target;
        return null;
      }
      function hostAct(id, data) {
        if (!run || !data || data.seed !== run.state.seed || !Number.isInteger(data.room) || data.room < firstRoom(run.state.room) || data.room > run.state.room) return;
        if (data.room !== run.state.room && !['hide', 'unhide', 'drawer', 'drawer-close'].includes(data.kind)) return;
        const room = rooms[data.room - 1];
        const target = targetFor(room, data.kind, data.index);
        const remote = remotes.find((p) => p.id === id);
        const at = id === self() ? actor.position : remote?.action?.area === HOTEL_AREA ? remote.position : null;
        if (!target || !at || distance(at, target) > (id === self() ? 1.6 : 2.15)) return;
        if (run.act(id, data.kind, data.index, data.room)) publish();
      }
      function act(kind, index) {
        if (!snapshot || !inHotel()) return;
        const data = { kind, index, seed: snapshot.seed, room: localRoom.number };
        if (authority()) hostAct(self(), data);
        else send('act', data);
      }
      hooks.on('multiplayer:remotes', (list) => { remotes = list; });
      hooks.on('multiplayer:event', (name, data, { id }) => {
        if (!name.startsWith(`${TOPIC}:`)) return;
        const kind = name.slice(TOPIC.length + 1);
        if (!authority()) {
          if (id !== mp.hostId()) return;
          if (kind === 'state' && Number.isSafeInteger(data?.seq) && data.seq > lastSerial && (data.s === null || validSnapshot(data.s))) {
            lastSerial = data.seq;
            heartbeat = 0;
            if (data.s === null) { requested = false; snapshot = null; returnLobby(); }
            else if (requested) apply(data.s);
          } else if (kind === 'notice' && data?.to === self()) {
            requested = false;
            context.showToast(t('hotel.joinUnavailable'));
          }
          return;
        }
        if (typeof id !== 'string' || id.length > 64 || !mp.members().includes(id)) return;
        if (kind === 'join') {
          const remote = remotes.find((p) => p.id === id);
          if (run && remote && remote.action?.area === 'room' && distance(remote.position, entrance) < 2.3 && run.join(id)) publish();
          else send('notice', { to: id });
        } else if (kind === 'leave' && run) {
          run.remove(id);
          publish();
        } else if (kind === 'retry' && run && data?.seed === run.state.seed && run.state.party.some(([member]) => member === id)) restart();
        else if (kind === 'act') hostAct(id, data);
      });
      hooks.on('multiplayer:leave', () => {
        if (localRoom && !authority()) returnLobby();
        // The P2P room was closed. Never keep an orphaned cooperative run.
        if (run?.state.party.some(([id]) => id !== 'local')) {
          run = null;
          requested = false;
          snapshot = null;
          returnLobby();
        }
        if (!run) { requested = false; snapshot = null; returnLobby(); }
        lastSerial = -1;
      });
      function toggleLight() {
        if (!inHotel() || localHidden || terminal(snapshot.phase)) return;
        flashlightOn = !flashlightOn && battery > 0;
        sound.play('switch', 0.6);
      }
      light.addEventListener('click', toggleLight);
      retry.addEventListener('click', restart);
      exit.addEventListener('click', leave);
      context.register('command', 'hotelFlashlight', toggleLight);
      context.register('keybind', 'hotelFlashlight', { key: 'KeyF', label: t('hotel.flashlight'), group: t('hotel.name') });

      function action(target, verb, name, run, reach = 1.3) {
        return { target, verb: t(`hotel.${verb}`), name, run, reach };
      }
      context.register('interactable', TOPIC, {
        action() {
          if (!inHotel()) return portal.area() === 'room' ? action(entrance, 'open', t('hotel.name'), begin, 1.4) : null;
          const room = localRoom;
          const s = snapshot;
          const number = room.number;
          if (terminal(s.phase)) return action(actor.position, s.phase === 'failed' ? 'retry' : 'exit', t('hotel.name'),
            s.phase === 'failed' ? restart : leave);
          if (s.phase === 'opening') return null;
          if (localHidden) return action(room.hidePosition, 'unhide', t('hotel.closet'), () => act('unhide'));
          const actions = [action(room.hideTarget, 'hide', t('hotel.closet'), () => act('hide'))];
          const mask = openedDrawers(s, number);
          const keyIndex = room.plan.keyDrawer;
          const keyVisible = number === s.room && keyIndex >= 0 && !s.key && Boolean(mask & (1 << keyIndex));
          if (keyVisible) actions.push(action(room.drawers[keyIndex].target, 'take', t('hotel.key'), () => act('key'), 1.25));
          for (const drawer of room.drawers) {
            const open = Boolean(mask & (1 << drawer.index));
            if (keyVisible && drawer.index === keyIndex) continue;
            actions.push(action(drawer.target, open ? 'closeDrawer' : 'openDrawer',
              `${t('hotel.drawer')} ${drawer.index + 1}`, () => act(open ? 'drawer-close' : 'drawer', drawer.index), 1.25));
          }
          if (room.plan.battery && !collected.has(number)) actions.push(action(
            { x: room.keyTarget.x, z: room.keyTarget.z + 0.65 }, 'take', t('hotel.battery'), () => {
              collected.add(number);
              battery = Math.min(100, battery + 45);
              sound.play('switch', 0.55);
            }, 0.8));
          const ready = s.phase === 'safe' && (room.plan.keyDrawer < 0 || s.key) && !s.party.some(([, hidden]) => hidden);
          if (number === s.room) actions.push({
            ...action(room.exit, ready ? 'open' : 'check', doorNumber(s.room), () => {
              if (ready) act('door');
              else context.showToast(t(s.phase !== 'safe' ? 'hotel.wait' : room.plan.keyDrawer >= 0 && !s.key ? 'hotel.locked' : 'hotel.teamWait'));
            }, 1.45)
          });
          return actions;
        }
      });

      const frozen = () => inHotel() && (localHidden || snapshot.phase === 'opening' || terminal(snapshot.phase));
      hooks.filter('input:move', (move) => frozen() ? { forward: 0, right: 0 } : move);
      hooks.guard('player:height', () => !frozen());
      hooks.guard('player:posture', () => !inHotel());
      hooks.guard('player:sit', () => !inHotel());
      hooks.guard('player:lie-down', () => !inHotel());
      hooks.guard('photo:start', () => !inHotel());
      hooks.guard('view:arms', () => !inHotel() || !localHidden);
      hooks.guard('view:avatar', () => !inHotel() || !localHidden);
      hooks.filter('multiplayer:action', (a) => ({ ...a, hotelHidden: inHotel() && localHidden }));
      hooks.filter('multiplayer:receive-action', (a, raw) => ({ ...a, hotelHidden: raw.hotelHidden === true }));
      hooks.guard('multiplayer:remote-visible', (remote) => !remote.action?.hotelHidden || !inHotel());

      hooks.on('player:update', (dt) => {
        networkClock += dt;
        if (run && !authority()) { run = null; requested = false; returnLobby(); }
        if (run && authority()) {
          const phase = run.state.phase;
          const frontier = run.state.room;
          if (!context.app.modal.isOpen() || mp.isConnected()) run.tick(dt);
          if (networkClock >= 0.24 || phase !== run.state.phase || frontier !== run.state.room) {
            run.rename('local', self());
            const members = mp.selfId() ? mp.members() : [];
            if (mp.selfId()) for (const [id] of [...run.state.party]) {
              if (id !== self() && !members.includes(id)) run.remove(id);
            }
            publish();
          }
        } else if (requested && !authority()) {
          heartbeat += dt;
          if (heartbeat > 8) {
            requested = false;
            lastSerial = -1;
            snapshot = null;
            returnLobby();
            context.showToast(t('hotel.connection'));
          }
        }
        gate.pivot.rotation.y = THREE.MathUtils.damp(gate.pivot.rotation.y, inHotel() ? Math.PI / 2 : 0, 4, dt);
        if (!inHotel()) return;
        const s = run && authority() ? run.state : snapshot;
        if (!localHidden) localRoom = roomAt(actor.position.z);
        const room = localRoom;
        const number = room.number;
        if (localHidden) actor.position.set(room.hidePosition.x, 0, room.hidePosition.z);
        clock += dt;
        ambient -= dt;
        if (ambient <= 0 && !terminal(s.phase)) { sound.play('ambient', 0.4); ambient = 7; }
        const active = activeRooms();
        const preview = rooms[s.room];
        const visible = preview ? [...active, preview] : active;
        for (const candidate of rooms) {
          const n = candidate.number;
          candidate.group.visible = visible.includes(candidate);
          if (!candidate.group.visible) continue;
          const threatened = n >= s.room - 2 && n <= s.room;
          const broken = Boolean(s.broken & (1 << (n - 1)));
          const flicker = broken ? 0 : threatened && s.phase === 'warning' ? 0.58 + 0.30 * Math.sin(clock * 5) :
            threatened && s.phase === 'passing' ? 0.07 : threatened && s.phase === 'rebound' ? 0.25 : candidate.plan.dark ? 0.16 : 1;
          candidate.lightLevel = 8 * flicker;
          candidate.bulbMaterial.emissiveIntensity = 0.8 * flicker;
          for (const { hinge, side } of candidate.shutters) {
            hinge.rotation.y = THREE.MathUtils.damp(hinge.rotation.y, localHidden && candidate === room ? 0 : -side * Math.PI / 2, 9, dt);
          }
          const mask = openedDrawers(s, n);
          for (const drawer of candidate.drawers) drawer.mesh.position.x = THREE.MathUtils.damp(
            drawer.mesh.position.x, candidate.tableX - 0.46 - ((mask & (1 << drawer.index)) ? 0.46 : 0), 10, dt);
          candidate.key.visible = n === s.room && candidate.plan.keyDrawer >= 0 && !s.key && Boolean(mask & (1 << candidate.plan.keyDrawer));
          candidate.key.rotation.y += dt * 0.9;
          candidate.battery.visible = candidate.plan.battery && !collected.has(n);
          candidate.creature.visible = false;
          candidate.door.pivot.rotation.y = THREE.MathUtils.damp(candidate.door.pivot.rotation.y,
            doorIsOpen(s, n) || (n === s.room && s.phase === 'opening') ? Math.PI / 2 : 0, 8, dt);
        }
        hotelLights.update(visible, actor.position);
        if (s.phase === 'passing' || s.phase === 'failed') {
          const start = rooms[Math.max(firstRoom(s.room), s.room - 2) - 1].bounds.maxZ - 0.4;
          const end = rooms[s.room - 1].bounds.minZ + 0.4;
          const amount = s.phase === 'failed' ? 0.8 : 1 - s.time / 2.6;
          const z = THREE.MathUtils.lerp(s.pass ? end : start, s.pass ? start : end, amount);
          const target = roomAt(z);
          if (target) {
            target.creature.visible = true;
            target.creature.position.set(Math.sin(clock * 13) * 0.12, 1.5 + Math.sin(clock * 9) * 0.12, z - target.centre.z);
            target.creature.rotation.y = s.pass ? 0 : Math.PI;
          }
        }
        if (flashlightOn && !localHidden && !terminal(s.phase)) {
          battery = Math.max(0, battery - dt * 1.05);
          if (!battery) flashlightOn = false;
        }
        flashlight.visible = true;
        flashlight.intensity = flashlightOn && !localHidden && !terminal(s.phase) ? 22 : 0;
        hud.dataset.phase = s.phase;
        hud.dataset.hidden = String(localHidden);
        title.textContent = `${doorNumber(number)} / ${doorNumber(ROOM_COUNT)}`;
        meta.textContent = `${t(`hotel.layout.${room.plan.layout}`)} · ${t('hotel.team')} ${s.party.length} · ${t('hotel.battery')} ${Math.ceil(battery)}%`;
        progress.style.width = `${((s.room - 1 + Number(s.phase === 'complete')) / ROOM_COUNT) * 100}%`;
        light.textContent = t(flashlightOn ? 'hotel.lightOff' : 'hotel.lightOn');
        light.disabled = battery <= 0 || localHidden || terminal(s.phase);
        const message = s.phase === 'failed' ? 'failed' : s.phase === 'complete' ? 'complete' :
          s.phase === 'warning' ? 'warning' : s.phase === 'passing' ? 'passing' : s.phase === 'rebound' ? 'rebound' :
          s.phase === 'opening' ? 'opening' : localHidden ? 'hidden' :
          number === s.room && room.plan.keyDrawer >= 0 && !s.key ? 'findKey' : number < s.room ? 'backtrack' : 'next';
        const text = t(`hotel.${message}`);
        if (hint.textContent !== text) hint.textContent = text;
        retry.hidden = s.phase !== 'failed';
      });
      hooks.on('player:render', () => {
        if (!inHotel()) return;
        // Keep orbit cameras on the player's side of the walls. The flashlight is
        // attached to the actor rather than the orbit camera.
        if (!player.firstPerson()) {
          const b = localRoom.bounds;
          camera.position.x = THREE.MathUtils.clamp(camera.position.x, b.minX + 0.12, b.maxX - 0.12);
          camera.position.z = THREE.MathUtils.clamp(camera.position.z, b.minZ + 0.12, b.maxZ - 0.12);
          camera.position.y = THREE.MathUtils.clamp(camera.position.y, 0.15, 2.66);
          camera.lookAt(actor.position.x, actor.position.y + 1.15, actor.position.z);
        }
        if (!flashlight.visible) return;
        flashlight.position.set(actor.position.x, actor.position.y + 1.35, actor.position.z);
        const yaw = player.view.state.yaw;
        const pitch = player.view.state.pitch;
        const sign = player.view.state.mode === 2 ? -1 : 1;
        direction.set(Math.sin(yaw) * Math.cos(pitch) * sign, -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch) * sign);
        flashlight.target.position.copy(flashlight.position).addScaledVector(direction, 6);
      });
      context.onDispose(() => {
        returnLobby();
        hud.remove();
        disposeHotel([gate.frame, ...rooms.map((room) => room.group)]);
        flashlight.removeFromParent();
        flashlight.target.removeFromParent();
        flashlight.dispose();
        hotelLights.dispose();
        sound.dispose();
      });
      return { leave, restart };
    }
  };
}
