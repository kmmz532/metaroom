import * as THREE from 'three';
import { VIEW } from 'metaroom';
import { createRun, doorNumber, planRoom, roomId, ROOM_COUNT, validSnapshot } from './game.js';
import { createDoor, createHotelRoom, createPalette, disposeHotel } from './hotel.js';
import { createHotelSound } from './sound.js';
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
      let savedView = null;
      let savedBackground = null;
      let savedFog = null;
      let lastPhase = '';
      let lastOpened = 0;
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

      const inHotel = () => localRoom !== null && portal.area() === localRoom.id;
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
        rooms = Array.from({ length: ROOM_COUNT }, (_, i) => createHotelRoom(scene, palette, i + 1, planRoom(value, i + 1)));
        builtSeed = value;
        battery = 100;
        flashlightOn = false;
        collected.clear();
      }
      for (let i = 0; i < ROOM_COUNT; i++) {
        context.register('area', roomId(i + 1), {
          get group() { return rooms[i]?.group; },
          get bounds() { return rooms[i]?.bounds; },
          colliders: () => {
            const room = rooms[i];
            if (!room) return [];
            return localHidden ? room.colliders : [...room.colliders, room.closetCollider];
          }
        });
      }
      function beginView() {
        if (savedView !== null) return;
        savedView = { ...player.view.state };
        savedBackground = scene.background;
        savedFog = scene.fog;
        if (player.photo.state.active) player.photo.toggle();
        player.view.setMode(VIEW.FIRST);
        for (const [lamp] of hemispheres) lamp.intensity = 0.32;
        scene.background = background;
        scene.fog = fog;
        hud.hidden = false;
      }
      function restoreView() {
        if (savedView !== null) {
          for (const [lamp, intensity] of hemispheres) lamp.intensity = intensity;
          scene.background = savedBackground;
          scene.fog = savedFog;
          player.view.setMode(savedView.mode);
          player.view.setPitch(savedView.pitch);
          savedView = null;
        }
        flashlight.visible = false;
        flashlightOn = false;
        localRoom = null;
        localHidden = false;
        hud.hidden = true;
      }
      function returnLobby() {
        if (localRoom) {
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
        const room = rooms[s.room - 1];
        if (localRoom !== room || fresh) {
          localRoom = room;
          localHidden = false;
          portal.setArea(room.id);
          position(room.spawn);
          lastPhase = '';
          lastOpened = 0;
          lastKey = false;
          clock = 0;
          ambient = 0;
        }
        if (localHidden !== member[1]) {
          localHidden = member[1];
          position(localHidden ? room.hidePosition : room.hideTarget, room.hideYaw);
          sound.play('door', 0.3);
        }
        if (lastOpened !== s.opened) sound.play('drawer', 0.6);
        if (!lastKey && s.key) sound.play('key', 0.7);
        lastOpened = s.opened;
        lastKey = s.key;
        if (lastPhase !== s.phase) {
          lastPhase = s.phase;
          if (s.phase === 'warning' || s.phase === 'rebound') sound.play('warning', 0.55);
          if (s.phase === 'passing') sound.play(room.plan.threat === 'echo' ? 'echo' : 'rush', 0.65);
          if (s.phase === 'failed') sound.play('fail', 0.55);
          if (s.phase === 'complete') sound.play('win', 0.6);
          if (s.phase === 'opening') sound.play('door', 0.75);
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
          sound.play('door');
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
        if (kind === 'drawer') return room.drawers[index]?.target;
        if (kind === 'key') return room.keyTarget;
        return null;
      }
      function hostAct(id, data) {
        if (!run || !data || data.seed !== run.state.seed || data.room !== run.state.room) return;
        const room = rooms[data.room - 1];
        const target = targetFor(room, data.kind, data.index);
        const remote = remotes.find((p) => p.id === id);
        const at = id === self() ? actor.position : remote?.action?.area === room.id ? remote.position : null;
        if (!target || !at || distance(at, target) > (id === self() ? 1.6 : 2.15)) return;
        if (run.act(id, data.kind, data.index)) publish();
      }
      function act(kind, index) {
        if (!snapshot || !inHotel()) return;
        const data = { kind, index, seed: snapshot.seed, room: snapshot.room };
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
          if (terminal(s.phase)) return action(actor.position, s.phase === 'failed' ? 'retry' : 'exit', t('hotel.name'),
            s.phase === 'failed' ? restart : leave);
          if (s.phase === 'opening') return null;
          if (localHidden) return action(room.hidePosition, 'unhide', t('hotel.closet'), () => act('unhide'));
          const actions = [action(room.hideTarget, 'hide', t('hotel.closet'), () => act('hide'))];
          const drawer = room.drawers.find((d) => !(s.opened & (1 << d.index)));
          const keyIndex = room.plan.keyDrawer;
          if (keyIndex >= 0 && !s.key && (s.opened & (1 << keyIndex))) {
            actions.push(action(room.keyTarget, 'take', t('hotel.key'), () => act('key')));
          } else if (drawer) {
            actions.push(action(drawer.target, 'search', `${t('hotel.drawer')} ${drawer.index + 1}`, () => act('drawer', drawer.index)));
          }
          if (room.plan.battery && !collected.has(s.room)) actions.push(action(
            { x: room.keyTarget.x, z: room.keyTarget.z + 0.65 }, 'take', t('hotel.battery'), () => {
              collected.add(s.room);
              battery = Math.min(100, battery + 45);
              sound.play('key', 0.35);
            }, 0.8));
          const ready = s.phase === 'safe' && (room.plan.keyDrawer < 0 || s.key) && !s.party.some(([, hidden]) => hidden);
          actions.push({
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
      hooks.filter('multiplayer:action', (a) => ({ ...a, hotelHidden: inHotel() && localHidden }));
      hooks.filter('multiplayer:receive-action', (a, raw) => ({ ...a, hotelHidden: raw.hotelHidden === true }));
      hooks.guard('multiplayer:remote-visible', (remote) => !remote.action?.hotelHidden || !inHotel());
      hooks.on('player:before-update', () => {
        if (inHotel() && player.view.state.mode !== VIEW.FIRST) player.view.setMode(VIEW.FIRST);
      });
      hooks.on('player:update', (dt) => {
        networkClock += dt;
        if (run && !authority()) { run = null; requested = false; returnLobby(); }
        if (run && authority()) {
          run.rename('local', self());
          if (mp.selfId()) for (const [id] of [...run.state.party]) {
            if (id !== self() && !mp.members().includes(id)) run.remove(id);
          }
          if (!context.app.modal.isOpen() || mp.isConnected()) run.tick(dt);
          apply(run.snapshot());
          if (networkClock >= 0.24) publish();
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
        const s = snapshot;
        const room = localRoom;
        if (localHidden) actor.position.set(room.hidePosition.x, 0, room.hidePosition.z);
        clock += dt;
        ambient -= dt;
        if (ambient <= 0 && !terminal(s.phase)) { sound.play('ambient', 0.4); ambient = 7; }
        const flicker = s.phase === 'warning' ? 0.58 + 0.30 * Math.sin(clock * 5) : s.phase === 'passing' ? 0.07 : s.phase === 'rebound' ? 0.25 : room.plan.dark ? 0.16 : 1;
        for (const lamp of room.lights) lamp.intensity = 8 * flicker;
        for (const { hinge, side } of room.shutters) {
          hinge.rotation.y = THREE.MathUtils.damp(hinge.rotation.y, localHidden ? 0 : -side * Math.PI / 2, 9, dt);
        }
        for (const drawer of room.drawers) drawer.mesh.position.x = THREE.MathUtils.damp(
          drawer.mesh.position.x, room.tableX - 0.46 - ((s.opened & (1 << drawer.index)) ? 0.46 : 0), 10, dt);
        room.key.visible = room.plan.keyDrawer >= 0 && !s.key && Boolean(s.opened & (1 << room.plan.keyDrawer));
        room.key.rotation.y += dt * 0.9;
        room.battery.visible = room.plan.battery && !collected.has(s.room);
        room.creature.visible = s.phase === 'passing' || s.phase === 'failed';
        if (room.creature.visible) {
          const amount = s.phase === 'failed' ? 0.8 : 1 - s.time / 2.6;
          const travel = (room.bounds.maxZ - room.bounds.minZ) / 2 - 0.5;
          room.creature.position.set(Math.sin(clock * 13) * 0.12, 1.5 + Math.sin(clock * 9) * 0.12,
            (s.pass ? -1 : 1) * (travel - amount * travel * 2));
          room.creature.rotation.y = s.pass ? 0 : Math.PI;
        }
        room.door.pivot.rotation.y = THREE.MathUtils.damp(room.door.pivot.rotation.y, s.phase === 'opening' || s.phase === 'complete' ? Math.PI / 2 : 0, 8, dt);
        if (flashlightOn && !localHidden && !terminal(s.phase)) {
          battery = Math.max(0, battery - dt * 1.05);
          if (!battery) flashlightOn = false;
        }
        flashlight.visible = flashlightOn && !localHidden && !terminal(s.phase);
        hud.dataset.phase = s.phase;
        hud.dataset.hidden = String(localHidden);
        title.textContent = `${doorNumber(s.room)} / ${doorNumber(ROOM_COUNT)}`;
        meta.textContent = `${t(`hotel.layout.${room.plan.layout}`)} · ${t('hotel.team')} ${s.party.length} · ${t('hotel.battery')} ${Math.ceil(battery)}%`;
        progress.style.width = `${((s.room - 1 + Number(s.phase === 'complete')) / ROOM_COUNT) * 100}%`;
        light.textContent = t(flashlightOn ? 'hotel.lightOff' : 'hotel.lightOn');
        light.disabled = battery <= 0 || localHidden || terminal(s.phase);
        const message = s.phase === 'failed' ? 'failed' : s.phase === 'complete' ? 'complete' :
          s.phase === 'warning' ? 'warning' : s.phase === 'passing' ? 'passing' : s.phase === 'rebound' ? 'rebound' :
          s.phase === 'opening' ? 'opening' : localHidden ? 'hidden' :
          room.plan.keyDrawer >= 0 && !s.key ? 'findKey' : 'next';
        const text = t(`hotel.${message}`);
        if (hint.textContent !== text) hint.textContent = text;
        retry.hidden = s.phase !== 'failed';
      });
      hooks.on('player:render', () => {
        if (!flashlight.visible) return;
        flashlight.position.copy(camera.position);
        camera.getWorldDirection(direction);
        flashlight.target.position.copy(camera.position).addScaledVector(direction, 6);
      });
      context.onDispose(() => {
        returnLobby();
        hud.remove();
        disposeHotel([gate.frame, ...rooms.map((room) => room.group)]);
        flashlight.removeFromParent();
        flashlight.target.removeFromParent();
        flashlight.dispose();
        sound.dispose();
      });
      return { leave, restart };
    }
  };
}
