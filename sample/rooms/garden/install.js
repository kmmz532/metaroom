// Registers the garden area with the app: meshes, area, daylight, equipment and interactions.
// Placement lives here; the features themselves are plugins.
import ball from 'metaroom/plugins/ball';
import daylight from 'metaroom/plugins/daylight';
import mirror from 'metaroom/plugins/mirror';
import paint from 'metaroom/plugins/paint';
import screen from 'metaroom/plugins/screen';
import spatialPen from 'metaroom/plugins/spatial-pen';
import videoPlayer from 'metaroom/plugins/video-player';
import water from 'metaroom/plugins/water';
import memberBoard from '../../plugins/member-board/index.js';
import { createGarden } from './index.js';
import { GARDEN, GARDEN_BOUNDS } from './layout.js';
import { PEN_TABLE_Z } from './features.js';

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

  host.registries.register('area', GARDEN_AREA, { group, bounds: GARDEN_BOUNDS, colliders: () => garden.colliders });

  if (!host.plugins.has('daylight')) host.use(daylight());
  const sun = host.plugins.get('daylight');
  const sky = sun.createSky();
  sky.position.set(GARDEN.x, 0, GARDEN.z - 9);
  group.add(sky);
  garden.applyDaylight(sun.state());
  hooks.on('daylight:change', garden.applyDaylight);

  if (!host.plugins.has('screen')) host.use(screen());
  host.plugins.get('screen').add('garden-stage', { mesh: garden.screen, size: [7.2, 2.4] });
  host.use(videoPlayer());
  host.use(paint({
    id: 'garden-paint',
    texture: garden.boardTexture,
    storageKey: 'sample:garden-board',
    sharedKey: 'garden.board',
    openDialog: (...args) => dialog.openDialog(...args),
    onDialogClose: (fn) => dialog.onDialogClose(fn),
    showToast
  }));
  host.registries.register('interactable', 'garden-equipment', {
    action: () => inGarden() && host.plugins.get('portal')?.area() === GARDEN_AREA ? [
      {
        target: at(-16, 5.5),
        name: 'ホワイトボード',
        verb: '描く',
        reach: 2,
        label: 'Garden: Whiteboard',
        dialog: true,
        run: () => host.plugins.get('garden-paint').open()
      },
      {
        target: at(8.5, 16.5),
        name: 'ステージスクリーン',
        verb: '動画再生',
        reach: 2.5,
        label: 'Garden: Video',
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
    host.use(spatialPen({ ...placed, spawn: at(-16, PEN_TABLE_Z, 0.87) }));
    host.use(spatialPen({ ...placed, key: 'garden-pen-2', spawn: at(-15.65, PEN_TABLE_Z, 0.87), initialColor: 1 }));
    host.use(spatialPen({ ...placed, key: 'garden-pen-3', spawn: at(-16.35, PEN_TABLE_Z, 0.87), initialColor: 2 }));
    const colliders = () => garden.colliders;
    host.use(ball({ ...placed, colliders, spawn: at(-16, 12), storage: at(-14.55, 10, 0.22) }));
    host.use(ball({
      ...placed, colliders, id: 'garden-ball-2', label: '小さいボール',
      spawn: at(-12, 12), storage: at(-13.45, 10, 0.22),
      restitution: 0.8, friction: 1.4, color: '#72a9df', radius: 0.16
    }));
  }
  return { ...garden, installPlay };
}
