// Registers the garden area with the app: meshes, area, daylight, equipment and interactions.
// Placement lives here; the features themselves are plugins.
import ball from 'metaroom/plugins/ball';
import daylight from 'metaroom/plugins/daylight';
import mirror from 'metaroom/plugins/mirror';
import paint from 'metaroom/plugins/paint';
import screen from 'metaroom/plugins/screen';
import spatialPen from 'metaroom/plugins/spatial-pen';
import videoPlayer from 'metaroom/plugins/video-player';
import monitor from 'metaroom/plugins/monitor';
import water from 'metaroom/plugins/water';
import memberBoard from '../../plugins/member-board/index.js';
import { createGarden } from './index.js';
import { GARDEN, GARDEN_BOUNDS, PLACES } from './layout.js';
import { PLAY, STAGE } from './features.js';
import { drawGardenMap } from './map.js';

export const GARDEN_AREA = 'garden';
const at = (x, z, y) => (y === undefined ? { x: GARDEN.x + x, z: GARDEN.z + z } : { x: GARDEN.x + x, y, z: GARDEN.z + z });

export function installGarden(app, group) {
  const { host, hooks, dialog, showToast } = app;
  if (!host.plugins.has('water')) host.use(water({ prefPrefix: 'sample:' }));
  const garden = createGarden(group, { createWater: host.plugins.get('water').create });
  // Hidden until the area system shows it, so lobby frames skip garden work.
  group.visible = false;
  const inGarden = () => group.visible;
  hooks.on('frame', garden.update);

  host.registries.register('area', GARDEN_AREA, { group, build: garden.build, prepare: garden.prepare, bounds: GARDEN_BOUNDS, colliders: () => garden.colliders, supports: () => garden.supports });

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
  function openMap() {
    const panel = document.createElement('div');
    panel.className = 'garden-map-panel';
    const canvas = document.createElement('canvas');
    canvas.width = 624;
    canvas.height = 768;
    const targets = drawGardenMap(canvas.getContext('2d'), canvas.width, canvas.height, { x: -4.4, z: 16.5 }, { labels: false });
    const hint = document.createElement('p');
    hint.textContent = '地図上の施設名を押して移動';
    const map = document.createElement('div');
    Object.assign(map.style, { position: 'relative', width: '100%' });
    Object.assign(canvas.style, { display: 'block', width: '100%', height: 'auto' });
    map.append(canvas);
    for (const target of targets) {
      const { id } = target;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = PLACES[id].label;
      button.title = PLACES[id].label;
      Object.assign(button.style, {
        position: 'absolute', left: (target.x + target.width / 2) / canvas.width * 100 + '%',
        top: (target.y + target.height / 2) / canvas.height * 100 + '%',
        transform: 'translate(-50%, -50%)', minHeight: '24px', padding: '2px 5px',
        border: '1px solid #b9cbb0', borderRadius: '3px', background: '#203c36',
        color: '#fff6df', fontSize: 'clamp(10px, 2.5vw, 14px)', fontWeight: 'bold',
        whiteSpace: 'nowrap', cursor: 'pointer', touchAction: 'manipulation'
      });
      button.onclick = () => {
        const portal = host.plugins.get('portal');
        const portalId = 'garden-map:' + id;
        if (!portal || portal.area() !== GARDEN_AREA) return;
        const point = spawnPoint(id);
        const remove = portal.add({
          id: portalId, areas: [GARDEN_AREA, GARDEN_AREA],
          anchor: mapTarget, reach: 3, teleport: true,
          destination: () => point, facing: () => point.yaw
        });
        dialog.closeDialog();
        try {
          if (!portal.use(portalId)) showToast?.('移動できません。掲示板の近くで立って操作してください。');
        } finally { remove(); }
      };
      map.append(button);
    }
    panel.append(hint, map);
    dialog.openDialog('garden-map', '庭園マップ', panel);
  }
  host.registries.register('interactable', 'garden-equipment', {
    action: () => inGarden() && host.plugins.get('portal')?.area() === GARDEN_AREA ? [
      {
        target: mapTarget,
        name: '庭園マップ', verb: 'マップを開く', reach: 2.4,
        label: 'Garden: Map', dialog: true, run: openMap
      },
      {
        target: boardTarget,
        name: 'ホワイトボード',
        verb: '描く',
        reach: 2.4,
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
  function installPlay() {
    host.use(mirror({ prefPrefix: 'sample:' }));
    const reflector = host.plugins.get('mirror').create({ width: 8, height: 2.8, frame: 0x505b61 });
    reflector.position.set(GARDEN.x + 18.05, 0.1, GARDEN.z);
    reflector.rotation.y = -Math.PI / 2;
    group.add(reflector);
    const placed = { group, area: GARDEN_AREA, bounds: GARDEN_BOUNDS };
    const { penTable: pen, rack } = PLAY;
    host.use(spatialPen({ ...placed, spawn: at(pen.x, pen.z, 0.87) }));
    host.use(spatialPen({ ...placed, key: 'garden-pen-2', spawn: at(pen.x + 0.35, pen.z, 0.87), initialColor: 1 }));
    host.use(spatialPen({ ...placed, key: 'garden-pen-3', spawn: at(pen.x - 0.35, pen.z, 0.87), initialColor: 2 }));
    const colliders = () => garden.colliders;
    // Balls rest on the ground in front of the open rack.
    host.use(ball({ ...placed, colliders, spawn: at(-14.5, 8.5), storage: at(rack.x - 0.55, rack.z - 1.2, 0.22) }));
    host.use(ball({
      ...placed, colliders, id: 'garden-ball-2', label: '小さいボール',
      spawn: at(-12.8, 9.6), storage: at(rack.x + 0.55, rack.z - 1.2, 0.22),
      restitution: 0.8, friction: 1.4, color: '#72a9df', radius: 0.16
    }));
  }
  // Arrival points by place name (PLACES). Yaw 0 faces south (+Z), PI/2 east and PI north (the default).
  const SPAWN_YAW = { stage: Math.PI / 2, whiteboard: -Math.PI / 2 };
  function spawnPoint(name) {
    const place = PLACES[name];
    return place ? { ...at(place.x, place.z), yaw: SPAWN_YAW[name] ?? Math.PI } : null;
  }
  return { ...garden, installPlay, spawnPoint };
}
