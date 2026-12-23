// Registers the garden room with the app: meshes, room, daylight, equipment and interactions.
// Placement lives here; the features themselves are plugins.
import ball from 'metaroom/plugins/ball';
import daylight from 'metaroom/plugins/daylight';
import mirror from 'metaroom/plugins/mirror';
import paint from 'metaroom/plugins/paint';
import screen from 'metaroom/plugins/screen';
import spatialPen, { PEN_RADIUS } from 'metaroom/plugins/spatial-pen';
import videoPlayer from 'metaroom/plugins/video-player';
import { createSurfaceView } from 'metaroom/ui/surface-view.js';
import monitor from 'metaroom/plugins/monitor';
import water from 'metaroom/plugins/water';
import memberBoard from '../../plugins/member-board/index.js';
import { createGarden } from './index.js';
import { GARDEN, GARDEN_BOUNDS, PLACES, surfaceAt } from './layout.js';
import { FOUNTAIN, PEN_TRAY_Y, PLAY, STAGE, rackHeight } from './features.js';
import { createFountainSound } from './fountain-sound.js';
import { APPLE_COUNT, APPLE_EAT_ACTION_ID, APPLE_PICKUP_ACTION_ID, APPLE_RETURN_ACTION_ID, APPLE_HOLD_ACTION_ID, createAppleBasket, createAppleBasketInventory, createAppleEatingAction, createApplePickupAction, createAppleHoldingAction, setHeldAppleVisible, createAppleBasketAiGame } from './apple-basket.js';
import { drawGardenMap } from './map.js';

export const GARDEN_ROOM = 'garden';
// The hotel and the ryokan stay in sight from the far end of the garden.
const VIEW_DISTANCE = 72;
const at = (x, z, y) => (y === undefined ? { x: GARDEN.x + x, z: GARDEN.z + z } : { x: GARDEN.x + x, y, z: GARDEN.z + z });

export function installGarden(app, group) {
  const { host, hooks, dialog, showToast, t } = app;
  if (!host.plugins.has('water')) host.use(water({ prefPrefix: 'sample:' }));
  const garden = createGarden(group, { createWater: host.plugins.get('water').create });
  // Hidden until the room system shows it, so lobby frames skip garden work.
  group.visible = false;
  const inGarden = () => group.visible;
  hooks.on('frame', garden.update, { active: inGarden });
  hooks.filter('floor:surface', (surface, { x, y, z }) =>
    inGarden() ? surfaceAt(x - GARDEN.x, z - GARDEN.z, y) : surface);
  hooks.on('frame', createFountainSound({
    source: at(FOUNTAIN.x, FOUNTAIN.z),
    url: new URL('./assets/fountain.mp3', import.meta.url).href,
    audio: () => host.plugins.get('audio'),
    camera: app.camera,
    active: inGarden
  }), { active: inGarden });

  host.registries.register('room', GARDEN_ROOM, {
    group, build: garden.build, prepare: garden.prepare,
    bounds: GARDEN_BOUNDS, viewDistance: VIEW_DISTANCE,
    // Garden is open air: do not inherit the sample lobby's 2.8 m ceiling.
    ceilingAt: () => Infinity,
    colliders: () => garden.colliders, supports: () => garden.supports
  });

  if (!host.plugins.has('daylight')) host.use(daylight());
  const sun = host.plugins.get('daylight');
  const sky = sun.createSky();
  sky.position.set(GARDEN.x, 0, GARDEN.z - 9);
  group.add(sky);
  garden.applyDaylight(sun.state());
  hooks.on('daylight:change', garden.applyDaylight);

  if (!host.plugins.has('screen')) host.use(screen());
  host.plugins.get('screen').add('garden-stage', { mesh: garden.screen, size: [STAGE.width, STAGE.height] });
  if (!host.plugins.has('monitor')) host.use(monitor());
  host.plugins.get('monitor').enableSharedUrl('garden-stage');
  host.use(videoPlayer());
  host.plugins.get('video-player').enableSharedVideo('garden-stage');
  host.use(paint({
    id: 'garden-paint',
    texture: garden.boardTexture,
    storageKey: 'sample:garden-board',
    sharedKey: 'garden.board',
    openDialog: (...args) => dialog.openDialog(...args),
    onDialogClose: (fn) => dialog.onDialogClose(fn),
    showToast
  }));
  // Fixed targets: the action prompt treats an unchanged target as the same action.
  const boardTarget = at(PLAY.board.x + 0.6, PLAY.board.z);

  const screenTarget = at(STAGE.x, STAGE.z);
  const mapTarget = at(-4.4, 16.5);
  const mapView = createSurfaceView({
    camera: app.camera, modal: app.modal, hooks, id: 'garden-map',
    label: '庭園マップ', closeLabel: app.t('metaroom.dialog.close')
  });
  // The map is used on the notice board itself: the canvas and buttons cover its face exactly.
  function openMap() {
    const board = garden.mapBoard();
    if (!board) return;
    const { width, height } = board.geometry.parameters;
    const map = document.createElement('div');
    map.className = 'garden-map';
    const canvas = document.createElement('canvas');
    canvas.width = width * 240;
    canvas.height = height * 240;
    const targets = drawGardenMap(canvas.getContext('2d'), canvas.width, canvas.height, { x: -4.4, z: 16.5 }, { labels: false, note: '行き先を選ぶと移動' });
    map.append(canvas);
    for (const { id, x, y, width: w, height: h } of targets) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = PLACES[id].label;
      button.style.left = `${((x + w / 2) / canvas.width) * 100}%`;
      button.style.top = `${((y + h / 2) / canvas.height) * 100}%`;
      button.onclick = () => {
        const portal = host.plugins.get('portal');
        const portalId = 'garden-map:' + id;
        if (!portal || portal.room() !== GARDEN_ROOM) return;
        const point = spawnPoint(id);
        const remove = portal.add({
          id: portalId, rooms: [GARDEN_ROOM, GARDEN_ROOM],
          anchor: mapTarget, reach: 3, teleport: true,
          destination: () => point, facing: () => point.yaw
        });
        mapView.close({ instant: true });
        try {
          if (!portal.use(portalId)) showToast?.('移動できません。掲示板の近くで立って操作してください。');
        } finally { remove(); }
      };
      map.append(button);
    }
    mapView.open({ object: board, center: [0, 0, 0], size: [width, height] }, map);
  }
  host.registries.register('interactable', 'garden-equipment', {
    action: () => inGarden() && host.plugins.get('portal')?.room() === GARDEN_ROOM ? [
      {
        target: mapTarget,
        name: '庭園マップ', verb: 'マップを開く', reach: 2.4,
        label: 'Garden: Map', dialog: true, run: openMap
      },
      {
        target: boardTarget, interactionBounds: garden.boardBounds,
        name: 'ホワイトボード',
        verb: '描く',
        reach: 1.25,
        label: 'Garden: Whiteboard',
        dialog: true,
        run: () => host.plugins.get('garden-paint').open()
      },
      {
        // Anywhere on the stage court in front of the screen.
        target: screenTarget,
        name: 'ステージスクリーン',
        verb: 'ディスプレイを開く',
        reach: 7,
        label: 'Garden: Display',
        dialog: true,
        run: () => host.plugins.get('video-player').open('garden-stage')
      }
    ] : []
  });
  host.use(memberBoard({ draw: garden.updateMembers, visible: inGarden }));

  // Plugins that share state are installed after multiplayer, by the caller.
  function installPlay({ player } = {}) {
    if (!player?.playEmote) throw new Error('Garden play requires the local player');

    host.use(mirror({ prefPrefix: 'sample:' }));
    const reflector = host.plugins.get('mirror').create({ width: 8, height: 2.8, frame: 0x505b61 });
    reflector.position.set(GARDEN.x + 18.05, 0.1, GARDEN.z);
    reflector.rotation.y = -Math.PI / 2;
    group.add(reflector);
    const placed = { group, room: GARDEN_ROOM, bounds: GARDEN_BOUNDS };
    const { penTable: pen, rack } = PLAY;

    // Share one basket count across the room. The basket sits on an existing mirror-lounge table.
    const basket = createAppleBasket(group, at(15.5, -2.35, 0.4));
    const appleInventory = createAppleBasketInventory(basket);
    host.shared.value('garden.apple-basket', {
      get: () => basket.remaining,
      validate: value => Number.isInteger(value) && value >= 0 && value <= APPLE_COUNT,
      onChange: value => basket.setRemaining(value)
    });
    host.registries.register('avatar-action', APPLE_EAT_ACTION_ID, () => createAppleEatingAction());
    host.registries.register('avatar-action', APPLE_PICKUP_ACTION_ID, () => createApplePickupAction(null, basket.root.position));
    host.registries.register('avatar-action', APPLE_RETURN_ACTION_ID, () => createApplePickupAction(null, basket.root.position, true));
    host.registries.register('avatar-action', APPLE_HOLD_ACTION_ID, () => createAppleHoldingAction());
    const appleSnack = createAppleBasketAiGame({
      ai: () => host.plugins.get('ai-companion'),
      basket,
      room: () => host.plugins.get('portal')?.room(),
      world: () => ({ boxes: () => player.rooms.colliders(), bounds: player.rooms.bounds() })
    });
    host.registries.register('ai-game', 'garden-apple-snack', appleSnack);
    let eating = false;
    let picking = false;
    let returning = false;
    let eatingTime = 0;
    hooks.on('player:update', dt => {
      if (!eating && !picking && !returning) return;
      eatingTime += Math.max(0, Math.min(Number.isFinite(dt) ? dt : 0, 0.1));
      if (picking && eatingTime >= 0.55 && !appleInventory.holding) appleInventory.pickup();
      if (picking && eatingTime >= 1.05) {
        picking = false;
        // Pickup already removed exactly one fruit from the basket.
        player.playEmote(APPLE_HOLD_ACTION_ID, createAppleHoldingAction(player), {});
      }
      if (returning && eatingTime >= 1.05) {
        returning = false;
        appleInventory.returnToBasket();
        setHeldAppleVisible(player, false);
      }
      if (eating && eatingTime >= 2.25) { eating = false; appleInventory.eat(); setHeldAppleVisible(player, false); }
    }, { active: () => eating || picking || returning });
    host.registries.register('interactable', 'garden-apple-basket', {
      action: () => {
        if (!inGarden() || host.plugins.get('portal')?.room() !== GARDEN_ROOM || eating || picking || returning) return null;
        if (basket.remaining === 0 && !appleInventory.holding) {
          return {
            target: basket.root.position,
            name: t('sample.garden.appleBasket'),
            verb: t('sample.garden.refillApples'),
            reach: 1.6,
            run: () => {
              if (eating || picking || returning || basket.remaining !== 0 || appleInventory.holding) return;
              basket.setRemaining(APPLE_COUNT);
              showToast?.(t('sample.garden.applesRefilled'));
            }
          };
        }
        if (appleInventory.holding) {
          return [
            {
              target: basket.root.position,
              name: t('sample.garden.appleBasket'),
              verb: t('sample.garden.returnApple'),
              reach: 1.6,
              run: () => {
                if (!appleInventory.holding || returning || eating || picking) return;
                returning = true;
                eatingTime = 0;
                player.playEmote(APPLE_RETURN_ACTION_ID, createApplePickupAction(player, basket.root.position, true), {});
              }
            },
            {
              target: player.group.position,
              name: '手に持ったりんご',
              verb: t('sample.garden.eatApple'),
              reach: 1.6,
              run: () => {
                if (!appleInventory.holding || returning || eating || picking) return;
                eating = true;
                eatingTime = 0;
                player.playEmote(APPLE_EAT_ACTION_ID, createAppleEatingAction(player), {});
              }
            }
          ];
        }
        if (basket.remaining < 1) return null;
        return {
          target: basket.root.position,
          name: t('sample.garden.appleBasket'),
          verb: t('sample.garden.pickupApple'),
          reach: 1.6,
          run: () => {
            if (appleInventory.holding || eating || picking || returning || basket.remaining < 1) return;
            picking = true;
            eatingTime = 0;
            player.playEmote(APPLE_PICKUP_ACTION_ID, createApplePickupAction(player, basket.root.position), {});
          }
        };
      }
    });
    host.use(spatialPen({ ...placed, spawn: at(pen.x, pen.z, PEN_TRAY_Y + PEN_RADIUS) }));
    host.use(spatialPen({ ...placed, key: 'garden-pen-2', spawn: at(pen.x + 0.35, pen.z, PEN_TRAY_Y + PEN_RADIUS), initialColor: 1 }));
    host.use(spatialPen({ ...placed, key: 'garden-pen-3', spawn: at(pen.x - 0.35, pen.z, PEN_TRAY_Y + PEN_RADIUS), initialColor: 2 }));
    const solids = [...garden.colliders];
    const colliders = () => {
      // The garden is built in steps, so its lists may still be growing.
      if (solids.length !== garden.colliders.length + garden.details.length) solids.splice(0, Infinity, ...garden.colliders, ...garden.details);
      return solids;
    };
    host.use(ball({ ...placed, colliders, storage: at(rack.x - 0.4, rack.z, rackHeight(0.23)) }));
    host.use(ball({
      ...placed, colliders, id: 'garden-ball-2', label: '小さいボール',
      storage: at(rack.x + 0.4, rack.z, rackHeight(0.16)),
      restitution: 0.8, friction: 1.4, color: '#72a9df', radius: 0.16
    }));
  }
  // Arrival points by place name (PLACES). Yaw 0 faces south (+Z), PI/2 east and PI north (the default).
  const SPAWN_YAW = { stage: Math.PI / 2, whiteboard: -Math.PI / 2, 'ai-test': -Math.PI / 2, 'fambia-factory': -Math.PI / 2, lobby: 0 };
  function spawnPoint(name) {
    const place = PLACES[name];
    return place ? { ...at(place.x, place.z), yaw: SPAWN_YAW[name] ?? Math.PI } : null;
  }
  return { ...garden, installPlay, spawnPoint };
}
