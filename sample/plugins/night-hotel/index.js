import * as THREE from 'three';
import { VIEW } from 'metaroom';
import { createRun, doorNumber, needsKey, ROOM_COUNT } from './game.js';
import { createDoor, createHotelRoom, createPalette, disposeHotel } from './hotel.js';
import './style.css';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

export const lang = { ja_jp, en_us };

export default function nightHotel({ roomGroup, entrance = { x: 3, z: -3.86 }, returnPosition = { x: 3, z: -2.5 } }) {
  return {
    id: 'night-hotel',
    requires: ['portal'],
    setup(context) {
      const { scene, player, hooks, t } = context;
      const portal = context.plugin('portal');
      const audio = context.plugin('audio');
      const run = createRun();
      const { state } = run;
      const palette = createPalette();
      const gate = createDoor(roomGroup, palette, { ...entrance, label: 'HOTEL' });
      const rooms = Array.from({ length: ROOM_COUNT }, (_, i) => createHotelRoom(scene, palette, i + 1));
      const currentRoom = () => rooms.find((room) => room.id === portal.area());
      const inHotel = () => Boolean(currentRoom());
      const actor = player.group;
      const hemispheres = scene.children.filter((node) => node.isHemisphereLight).map((node) => [node, node.intensity]);
      let savedView = null;
      let savedBackground = null;
      let savedFog = null;
      let lastPhase = '';
      let hiddenRoom = null;
      let clock = 0;
      const background = new THREE.Color(0x100c0b);
      const fog = new THREE.FogExp2(0x100c0b, 0.075);
      const sound = (gain = 0.5) => audio?.playSfx('audio/click', { gain, share: false });

      const hud = document.createElement('section');
      hud.className = 'night-hotel-hud';
      hud.hidden = true;
      hud.innerHTML = '<div class="night-hotel-vignette"></div><div class="night-hotel-panel"><small>NIGHT HOTEL</small><strong></strong><p aria-live="polite"></p><div class="night-hotel-controls"><button type="button" data-retry></button><button type="button" data-exit></button></div></div>';
      const title = hud.querySelector('strong');
      const hint = hud.querySelector('p');
      const retry = hud.querySelector('[data-retry]');
      const exit = hud.querySelector('[data-exit]');
      retry.textContent = t('hotel.retry');
      exit.textContent = t('hotel.exit');
      document.body.append(hud);
      for (const button of [retry, exit]) {
        button.addEventListener('pointerdown', (event) => event.stopPropagation());
      }

      function position(at, yaw = Math.PI) {
        actor.position.set(at.x, 0, at.z);
        actor.rotation.y = yaw;
        player.view.setYaw(yaw);
        player.view.setPitch(0);
      }
      function setHidden(value) {
        const room = currentRoom();
        if (!room) return;
        state.hidden = value;
        hiddenRoom = value ? room : null;
        position(value ? room.hidePosition : room.hideTarget, Math.PI / 2);
        sound();
      }
      function resetRoom(room, number) {
        run.enter(number);
        hiddenRoom = null;
        room.key.visible = needsKey(number);
        room.door.pivot.rotation.y = 0;
        room.creature.visible = false;
        lastPhase = '';
        clock = 0;
      }
      function start() {
        if (savedView === null) {
          savedView = { ...player.view.state };
          savedBackground = scene.background;
          savedFog = scene.fog;
          for (const [light] of hemispheres) light.intensity = 0.30;
          scene.background = background;
          scene.fog = fog;
        }
        if (player.photo.state.active) player.photo.toggle();
        player.view.setMode(VIEW.FIRST);
        resetRoom(rooms[0], 1);
        position(rooms[0].spawn);
        hud.hidden = false;
      }
      function restore() {
        if (savedView === null) return;
        for (const [light, intensity] of hemispheres) light.intensity = intensity;
        scene.background = savedBackground;
        scene.fog = savedFog;
        player.view.setMode(savedView.mode);
        player.view.setPitch(savedView.pitch);
        savedView = null;
        hiddenRoom = null;
        state.hidden = false;
        state.phase = 'idle';
        hud.hidden = true;
      }
      function leave() {
        if (!inHotel() || portal.isUsing()) return;
        portal.setArea('room');
        restore();
        position(returnPosition, 0);
      }
      function restart() {
        if (!inHotel() || portal.isUsing()) return;
        portal.setArea(rooms[0].id);
        start();
      }
      exit.addEventListener('click', leave);
      retry.addEventListener('click', restart);

      for (const room of rooms) {
        context.register('area', room.id, {
          group: room.group,
          bounds: room.bounds,
          colliders: () => hiddenRoom === room ? room.colliders : [...room.colliders, room.closetCollider]
        });
      }
      function passage({ id, from, to, anchor, pivot, destination, canUse, label, reverse = false }) {
        let started = false;
        context.onDispose(portal.add({
          id,
          areas: [from, to],
          anchor,
          reach: 1.4,
          name: label,
          verb: () => t('hotel.open'),
          canUse: () => portal.area() === from && canUse(),
          teleport: true,
          destination: () => destination,
          facing: () => reverse ? 0 : Math.PI,
          prepare(dt) {
            if (!started) {
              started = true;
              sound();
            }
            pivot.rotation.y = Math.min(Math.PI / 2, pivot.rotation.y + dt * 3.6);
            return pivot.rotation.y >= Math.PI / 2;
          },
          finish(dt) {
            pivot.rotation.y = Math.max(0, pivot.rotation.y - dt * 5);
            if (pivot.rotation.y > 0) return false;
            started = false;
            return true;
          }
        }));
      }
      passage({
        id: 'hotel-entry', from: 'room', to: rooms[0].id, anchor: entrance, pivot: gate.pivot,
        destination: rooms[0].spawn, canUse: () => true, label: () => t('hotel.name')
      });
      rooms.forEach((room, i) => {
        if (i === rooms.length - 1) return;
        passage({
          id: `hotel-door-${i + 1}`, from: room.id, to: rooms[i + 1].id, anchor: room.exit,
          pivot: room.door.pivot, destination: rooms[i + 1].spawn, canUse: run.canAdvance,
          label: () => doorNumber(i + 1)
        });
      });
      hooks.on('portal:enter', ({ id, to }) => {
        if (id === 'hotel-entry') start();
        else if (id.startsWith('hotel-door-')) {
          const number = rooms.findIndex((room) => room.id === to) + 1;
          resetRoom(rooms[number - 1], number);
          position(rooms[number - 1].spawn);
        }
      });

      context.register('interactable', 'night-hotel', {
        action() {
          const room = currentRoom();
          if (!room) return null;
          if (state.phase === 'failed' || state.phase === 'complete') {
            return { target: actor.position, reach: 1, verb: t(state.phase === 'failed' ? 'hotel.retry' : 'hotel.exit'),
              name: t('hotel.name'), run: state.phase === 'failed' ? restart : leave };
          }
          if (state.hidden) return { target: room.hidePosition, reach: 1.5, verb: t('hotel.unhide'), name: t('hotel.closet'), run: () => setHidden(false) };
          const actions = [{
            target: room.hideTarget, reach: 1.1, verb: t('hotel.hide'), name: t('hotel.closet'), run: () => setHidden(true)
          }];
          if (needsKey(state.room) && !state.key) actions.push({
            target: room.keyTarget, reach: 1.2, verb: t('hotel.take'), name: t('hotel.key'),
            run: () => { state.key = true; room.key.visible = false; sound(); }
          });
          if (!run.canAdvance()) actions.push({
            target: room.exit, reach: 1.5, verb: t('hotel.check'), name: doorNumber(state.room),
            run: () => context.showToast(t(state.phase !== 'safe' ? 'hotel.wait' : 'hotel.locked'))
          });
          else if (state.room === ROOM_COUNT) actions.push({
            target: room.exit, reach: 1.5, verb: t('hotel.open'), name: doorNumber(state.room),
            run: () => { if (run.finish()) sound(0.8); }
          });
          return actions;
        }
      });
      const frozen = () => inHotel() && (state.hidden || ['failed', 'complete'].includes(state.phase));
      hooks.filter('input:move', (move) => frozen() ? { forward: 0, right: 0 } : move);
      hooks.guard('player:height', () => !frozen());
      hooks.guard('menu:open', () => !portal.isUsing() || !inHotel());
      hooks.on('player:update', (dt) => {
        const room = currentRoom();
        if (!room) {
          restore();
          return;
        }
        if (state.hidden) actor.position.set(room.hidePosition.x, 0, room.hidePosition.z);
        if (!portal.isUsing() && !context.app.modal.isOpen()) run.tick(dt);
        clock += dt;
        if (state.phase !== lastPhase) {
          lastPhase = state.phase;
          if (['warning', 'passing', 'failed'].includes(state.phase)) sound(0.85);
        }
        const flicker = state.phase === 'warning' ? 0.55 + 0.35 * Math.sin(clock * 6) : state.phase === 'passing' ? 0.12 : 1;
        for (const light of room.lights) light.intensity = 8 * flicker;
        for (const { hinge, side } of room.shutters) {
          const goal = state.hidden ? 0 : -side * Math.PI / 2;
          hinge.rotation.y = THREE.MathUtils.damp(hinge.rotation.y, goal, 9, dt);
        }
        room.key.rotation.y += dt * 0.9;
        room.creature.visible = state.phase === 'passing' || state.phase === 'failed';
        if (room.creature.visible) {
          const progress = state.phase === 'failed' ? 0.8 : 1 - state.time / 2.5;
          room.creature.position.set(0, 1.5, 3.6 - progress * 7.2);
        }
        if (state.phase === 'complete') room.door.pivot.rotation.y = Math.min(Math.PI / 2, room.door.pivot.rotation.y + dt * 3);
        hud.dataset.phase = state.phase;
        hud.dataset.hidden = String(state.hidden);
        title.textContent = `${doorNumber(state.room)} / ${doorNumber(ROOM_COUNT)}`;
        const message = state.phase === 'failed' ? 'failed' : state.phase === 'complete' ? 'complete' :
          state.phase === 'warning' ? 'warning' : state.phase === 'passing' ? 'passing' :
          state.hidden ? 'hidden' : needsKey(state.room) && !state.key ? 'findKey' : 'next';
        const text = t(`hotel.${message}`);
        if (hint.textContent !== text) hint.textContent = text;
        retry.hidden = state.phase !== 'failed';
      });
      context.onDispose(() => {
        if (inHotel()) {
          portal.setArea('room');
          position(returnPosition, 0);
        }
        restore();
        hud.remove();
        disposeHotel([gate.frame, ...rooms.map((room) => room.group)]);
      });
      return { leave, restart };
    }
  };
}
