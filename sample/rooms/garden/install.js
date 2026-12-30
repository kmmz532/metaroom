// Registers the garden room with the app: meshes, room, daylight, equipment and interactions.
// Placement lives here; the features themselves are plugins.
import { stopEmote } from 'metaroom/avatar/pose.js';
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
import { clampStairwellCamera, stairwellCeiling } from './stairwell-site.js';
import { FOUNTAIN, PEN_TRAY_Y, PLAY, STAGE, rackHeight } from './features.js';
import { createFountainSound } from './fountain-sound.js';
import { APPLE_EAT_ACTION_ID, APPLE_PICKUP_ACTION_ID, APPLE_RETURN_ACTION_ID, APPLE_HOLD_ACTION_ID, AppleBasket, createAppleBasket, createAppleEatingAction, createApplePickupAction, createAppleReturnAction, createAppleHoldingAction, setHeldAppleVisible, createAppleBasketAiGame } from './apple-basket.js';
import { drawGardenMap } from './map.js';

export const GARDEN_ROOM = 'garden';
// The hotel and the ryokan stay in sight from the far end of the garden.
const VIEW_DISTANCE = 72;
const at = (x, z, y) => (y === undefined ? { x: GARDEN.x + x, z: GARDEN.z + z } : { x: GARDEN.x + x, y, z: GARDEN.z + z });

export function installGarden(context, group) {
  const { hooks, t } = context;
  const { dialog, showToast, modal } = context.ui;
  const { camera } = context.render;
  const plugin = (id) => context.plugin(id, { optional: true });
  if (!plugin('water')) context.use(water({ prefPrefix: 'sample:' }));
  const garden = createGarden(group, { createWater: plugin('water').create });
  // Hidden until the room system shows it, so lobby frames skip garden work.
  group.visible = false;
  const inGarden = () => group.visible;
  hooks.on('frame', garden.update, { active: inGarden });
  hooks.filter('floor:surface', (surface, { x, y, z }) =>
    inGarden() ? surfaceAt(x - GARDEN.x, z - GARDEN.z, y) : surface);
  hooks.filter('camera:clamp', (position, head) => {
    const me = context.player;
    return inGarden() && me?.view ? clampStairwellCamera(position, head, me.group.position, me.view.state.pitch) : position;
  });
  hooks.on('frame', createFountainSound({
    source: at(FOUNTAIN.x, FOUNTAIN.z),
    url: new URL('./assets/fountain.mp3', import.meta.url).href,
    audio: () => plugin('audio'),
    camera,
    active: inGarden
  }), { active: inGarden });

  context.register('room', GARDEN_ROOM, {
    // 庭園は身体同士が柔らかく押し合う
    avatarCollision: 'soft',
    group, build: garden.build, prepare: garden.prepare,
    bounds: GARDEN_BOUNDS, viewDistance: VIEW_DISTANCE,
    // Open air, except at the foot of the subway stairs.
    ceilingAt: stairwellCeiling,
    colliders: () => garden.colliders, supports: () => garden.supports
  });

  if (!plugin('daylight')) context.use(daylight());
  const sun = plugin('daylight');
  const sky = sun.createSky();
  sky.position.set(GARDEN.x, 0, GARDEN.z - 9);
  group.add(sky);
  garden.applyDaylight(sun.state());
  hooks.on('daylight:change', garden.applyDaylight);

  if (!plugin('screen')) context.use(screen());
  plugin('screen').add('garden-stage', { mesh: garden.screen, size: [STAGE.width, STAGE.height] });
  if (!plugin('monitor')) context.use(monitor());
  plugin('monitor').enableSharedUrl('garden-stage');
  context.use(videoPlayer());
  plugin('video-player').enableSharedVideo('garden-stage');
  context.use(paint({
    id: 'garden-paint',
    texture: garden.boardTexture,
    storageKey: 'sample:garden-board',
    openDialog: (...args) => dialog.openDialog(...args),
    onDialogClose: (fn) => dialog.onDialogClose(fn),
    showToast
  }));
  // Fixed targets: the action prompt treats an unchanged target as the same action.
  const boardTarget = at(PLAY.board.x + 0.6, PLAY.board.z);

  const screenTarget = at(STAGE.x, STAGE.z);
  const mapTarget = at(-4.4, 16.5);
  const mapView = createSurfaceView({
    camera, modal, hooks, id: 'garden-map',
    label: '庭園マップ', closeLabel: t('metaroom.dialog.close')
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
        const portal = plugin('portal');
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
  context.register('interactable', 'garden-equipment', {
    action: () => inGarden() && plugin('portal')?.room() === GARDEN_ROOM ? [
      {
        target: mapTarget,
        name: '庭園マップ', verb: 'マップを開く', reach: 2.4,
        label: 'Garden: Map', dialog: true, run: openMap
      },
      {
        target: boardTarget, interactionBounds: garden.boardBounds, front: Math.PI / 2,
        name: 'ホワイトボード',
        verb: '描く',
        reach: 1.25,
        label: 'Garden: Whiteboard',
        dialog: true,
        run: () => plugin('garden-paint').open()
      },
      {
        // Anywhere on the stage court in front of the screen.
        target: screenTarget,
        name: 'ステージスクリーン',
        verb: 'ディスプレイを開く',
        reach: 7,
        label: 'Garden: Display',
        dialog: true,
        run: () => plugin('video-player').open('garden-stage')
      }
    ] : []
  });
  context.use(memberBoard({ draw: garden.updateMembers, visible: inGarden }));

  // Plugins that share state are installed after multiplayer, by the caller.
  function installPlay({ player } = {}) {
    if (!player?.playEmote) throw new Error('Garden play requires the local player');

    context.use(mirror({ prefPrefix: 'sample:' }));
    const reflector = plugin('mirror').create({ width: 8, height: 2.8, frame: 0x505b61 });
    reflector.position.set(GARDEN.x + 18.05, 0.1, GARDEN.z);
    reflector.rotation.y = -Math.PI / 2;
    group.add(reflector);
    const placed = { group, room: GARDEN_ROOM, bounds: GARDEN_BOUNDS };
    const { penTable: pen, rack } = PLAY;

    // Share one basket count across the room. The basket sits on an existing mirror-lounge table.
    const basket = createAppleBasket(group, at(15.5, -2.35, 0.4));
    const { entities } = context;
    const apples = new AppleBasket();
    const holding = () => apples.heldBy(entities.selfId);
    let held = false;
    entities.place('garden.apple-basket', apples, {
      position: basket.root.position, prompts: false,
      onChange: () => {
        basket.setRemaining(apples.state.remaining);
        if (held && !holding()) setHeldAppleVisible(player, false);
        held = holding();
      }
    });
    context.register('avatar-action', APPLE_EAT_ACTION_ID, () => createAppleEatingAction());
    context.register('avatar-action', APPLE_PICKUP_ACTION_ID, () => createApplePickupAction(null, basket.root.position));
    context.register('avatar-action', APPLE_RETURN_ACTION_ID, () => createAppleReturnAction(null, basket.root.position));
    context.register('avatar-action', APPLE_HOLD_ACTION_ID, () => createAppleHoldingAction());
    const appleSnack = createAppleBasketAiGame({
      ai: () => plugin('ai-companion'),
      basket: {
        get remaining() { return apples.state.remaining; },
        feedCompanion: () => entities.perform(apples, 'feedCompanion')
      },
      position: basket.root.position,
      room: () => plugin('portal')?.room(),
      world: () => ({ boxes: () => player.rooms.colliders(), bounds: player.rooms.bounds() })
    });
    context.register('ai-game', 'garden-apple-snack', appleSnack);
    let eating = false;
    let picking = false;
    let taking = false;
    let returning = false;
    let eatingTime = 0;
    hooks.on('player:update', dt => {
      if (!eating && !picking && !returning) return;
      eatingTime += Math.max(0, Math.min(Number.isFinite(dt) ? dt : 0, 0.1));
      if (picking && !taking && eatingTime >= 0.55) {
        taking = true;
        entities.perform(apples, 'take');
      }
      if (picking && eatingTime >= 1.05) {
        picking = false;
        // Someone else may have taken the last apple first.
        if (!holding()) {
          stopEmote(player.emote);
          setHeldAppleVisible(player, false);
        }
        else player.playEmote(APPLE_HOLD_ACTION_ID, createAppleHoldingAction(player), {});
      }
      if (returning && eatingTime >= 1.05) {
        returning = false;
        entities.perform(apples, 'putBack');
      }
      if (eating && eatingTime >= 2.25) { eating = false; entities.perform(apples, 'eat'); }
    }, { active: () => eating || picking || returning });
    context.register('interactable', 'garden-apple-basket', {
      action: () => {
        if (!inGarden() || plugin('portal')?.room() !== GARDEN_ROOM || eating || picking || returning) return null;
        const { remaining } = apples.state;
        if (remaining === 0 && !holding()) {
          return {
            target: basket.root.position,
            name: t('sample.garden.appleBasket'),
            verb: t('sample.garden.refillApples'),
            reach: 1.6,
            run: async () => {
              if ((await entities.perform(apples, 'refill')).ok) showToast?.(t('sample.garden.applesRefilled'));
            }
          };
        }
        if (holding()) {
          return [
            {
              target: basket.root.position,
              name: t('sample.garden.appleBasket'),
              verb: t('sample.garden.returnApple'),
              reach: 1.6,
              run: () => {
                if (!holding() || returning || eating || picking) return;
                returning = true;
                eatingTime = 0;
                player.playEmote(APPLE_RETURN_ACTION_ID, createAppleReturnAction(player, basket.root.position), {});
              }
            },
            {
              target: player.group.position,
              name: '手に持ったりんご',
              verb: t('sample.garden.eatApple'),
              reach: 1.6,
              run: () => {
                if (!holding() || returning || eating || picking) return;
                eating = true;
                eatingTime = 0;
                player.playEmote(APPLE_EAT_ACTION_ID, createAppleEatingAction(player), {});
              }
            }
          ];
        }
        return {
          target: basket.root.position,
          name: t('sample.garden.appleBasket'),
          verb: t('sample.garden.pickupApple'),
          reach: 1.6,
          run: () => {
            if (holding() || eating || picking || returning) return;
            picking = true;
            taking = false;
            eatingTime = 0;
            player.playEmote(APPLE_PICKUP_ACTION_ID, createApplePickupAction(player, basket.root.position), {});
          }
        };
      }
    });
    context.use(spatialPen({ ...placed, spawn: at(pen.x, pen.z, PEN_TRAY_Y + PEN_RADIUS) }));
    context.use(spatialPen({ ...placed, key: 'garden-pen-2', spawn: at(pen.x + 0.35, pen.z, PEN_TRAY_Y + PEN_RADIUS), initialColor: 1 }));
    context.use(spatialPen({ ...placed, key: 'garden-pen-3', spawn: at(pen.x - 0.35, pen.z, PEN_TRAY_Y + PEN_RADIUS), initialColor: 2 }));
    const solids = [...garden.colliders];
    const colliders = () => {
      // The garden is built in steps, so its lists may still be growing.
      if (solids.length !== garden.colliders.length + garden.details.length) solids.splice(0, Infinity, ...garden.colliders, ...garden.details);
      return solids;
    };
    context.use(ball({ ...placed, colliders, storage: at(rack.x - 0.4, rack.z, rackHeight(0.23)) }));
    context.use(ball({
      ...placed, colliders, id: 'garden-ball-2', label: '小さいボール',
      storage: at(rack.x + 0.4, rack.z, rackHeight(0.16)),
      restitution: 0.8, friction: 1.4, color: '#72a9df', radius: 0.16
    }));
  }
  // Arrival points by place name (PLACES). Yaw 0 faces south (+Z), PI/2 east and PI north (the default).
  const SPAWN_YAW = { stage: Math.PI / 2, whiteboard: -Math.PI / 2, 'ai-test': -Math.PI / 2, 'fambia-factory': -Math.PI / 2, lobby: 0, station: Math.PI / 2, clubroom: 0, hotel: 0, ryokan: 0 };
  function spawnPoint(name) {
    const place = PLACES[name];
    return place ? { ...at(place.x, place.z), yaw: SPAWN_YAW[name] ?? Math.PI } : null;
  }
  return { ...garden, installPlay, spawnPoint };
}
