import * as THREE from 'three';
import { createLiveBatches } from 'metaroom/live-batch.js';
import { installShadowRelay } from './shadow-relay.js';
import { installGrandPiano } from './grand-piano.js';
import { buildLayout } from './layout.js';
import { GATE_SITES, sitePoint } from '../garden/gate-sites.js';
import { GARDEN } from '../garden/layout.js';
import { installCommonExhibits } from './common-exhibits.js';
import { installScienceExhibits } from './science-exhibits.js';
import { installWorkshopExhibits } from './workshop-exhibits.js';
import { installGlobeBrowser } from './globe-browser.js';
import { installWeatherDome } from './weather-dome.js';
import { installDreamAquarium } from './dream-aquarium.js';
import { installMeteorStrike } from './meteor-strike.js';
import { installReactionTable } from './reaction-table.js';
import { installFlockLantern } from './flock-lantern.js';
import { installMobControl } from './mob-control.js';
import { installPegDrop } from './peg-drop.js';
import { installModularSandbox } from './modular-sandbox.js';
import { installTidalOrrery } from './tidal-orrery.js';
import { installStudyQuiz } from './study-quiz.js';
import { installNewYearTree } from './new-year-tree.js';
import { installSpiQuiz } from './spi-quiz.js';
import { installCasino } from './casino.js';
import { installNetworkLab } from './network-lab.js';
import { installNetworkCampus } from './network-campus.js';
import { installGrokOracle } from './grok-oracle.js';
import { createGalleryCredits, installGallerySigns, mountPlaques } from './gallery-signs.js';
import { createSharedExhibits } from './shared-exhibits.js';
import { installAiRoomNpc } from './npc.js';
import { installResonanceExhibit } from './resonance-exhibit.js';
import { installRainChain } from './rain-chain.js';
import { installAiRoomMap } from './room-map.js';
import { installThresholdEcho } from './threshold-echo.js';

export const AI_TEST_ROOM = 'ai-test-room';
export const AI_TEST_ORIGIN = { x: 80, z: -40 };
const GATE = GATE_SITES['ai-test'], OUTSIDE = sitePoint(GATE, 0, 1.2);
export const AI_TEST_GATE = { x: GARDEN.x + GATE.x, z: GARDEN.z + GATE.z };
export const AI_TEST_BOUNDS = {
  minX: AI_TEST_ORIGIN.x - 56, maxX: AI_TEST_ORIGIN.x + 30,
  minZ: AI_TEST_ORIGIN.z - 96, maxZ: AI_TEST_ORIGIN.z + 6
};

export function installAiTestRoom(app, gardenGroup, auto = true, localPlayer = null, avatarModels = []) {
  const { host, scene, hooks, t, renderer, camera, invalidate, showToast } = app;
  const text = (key, values) => t('sample.aiTest.' + key, values);
  // An exhibit the visitor can operate. describe() returns the target, reach, name, verb and run.
  const exhibit = (id, describe) => host.registries.register('interactable', id, {
    action: () => (host.plugins.get('portal')?.room() === AI_TEST_ROOM ? describe() : null)
  });
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);
  const { x, z } = AI_TEST_ORIGIN;
  // Ambient exhibit animation is only needed while a visitor is nearby.
  // Keep the legacy behavior when no local player is available (e.g. isolated previews).
  const isNearby = (position, radius = 12) => {
    const playerPosition = localPlayer?.group?.position;
    if (!playerPosition) return true;
    const dx = playerPosition.x - position.x;
    const dz = playerPosition.z - position.z;
    return dx * dx + dz * dz <= radius * radius;
  };

  installResonanceExhibit({ THREE, group, exhibit, hooks, isNearby, localPlayer, invalidate, x, z, text, host });

  installRainChain({ group, hooks, isNearby, x, z });
  const material = color => new THREE.MeshStandardMaterial({ color, roughness: 0.75 });
  const wall = material(0x263746), trim = material(0x8ab8c1);
  const box = (dx, y, dz, w, h, d, mat) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x + dx, y, z + dz);
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const { partitions, cameraCutaways } = buildLayout({ x, z, box, material });
  // Painted canvas textures, for exhibits that want gradients and patterns
  // instead of the room's usual flat colours.
  const canvasTexture = (width, height, paint) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    paint(canvas.getContext('2d', { willReadFrequently: true }), width, height);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
  };

  const wood = material(0x79583e), frame = material(0x182b38);
  const colliders = [];
  const seats = [];
  const plaques = [];
  const { credit, nameplate } = createGalleryCredits({ x, z, group, wood, plaques });
  const shared = createSharedExhibits({ entities: app.entities });
  const context = { x, z, group, box, material, canvasTexture, exhibit, hooks, text, wall, trim, wood, frame, colliders, partitions, seats, host, localPlayer, isNearby, credit, nameplate, plaques, shared, entities: app.entities };
  const { sculpture, display } = installCommonExhibits(context);
  installScienceExhibits({ ...context, sculpture, display });
  installWorkshopExhibits(context);
  installGlobeBrowser({ ...context, display });
  installWeatherDome(context);
  installDreamAquarium(context);
  installMeteorStrike(context);
  installReactionTable(context);
  installFlockLantern(context);
  installPegDrop(context);
  installModularSandbox(context);
  installTidalOrrery(context);
  installStudyQuiz(context);
  installNewYearTree(context);
  installSpiQuiz(context);
  installNetworkCampus(context);
  installGrokOracle(context);

  installAiRoomMap({ app, group, host, localPlayer, showToast, text, x, z, roomId: AI_TEST_ROOM });
  installMobControl(context);
  const casinoShift = -35;
  const casinoContext = {
    ...context,
    z: z + casinoShift,
    box: (dx, y, dz, w, h, d, mat) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(x + dx, y, z + casinoShift + dz);
      mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    }
  };
  installNetworkLab(context);
  installCasino(casinoContext);
  installShadowRelay(context);
  installGrandPiano({ ...context, roomId: AI_TEST_ROOM });
  installGallerySigns(context);
  mountPlaques(plaques, group, wood);
  installAiRoomNpc({
    ...context, roomId: AI_TEST_ROOM, renderer, camera, invalidate, showToast,
    t, dialog: app.dialog, view: localPlayer?.view, avatarModels
  });
  installThresholdEcho({ group, hooks, localPlayer, box, x, z });

  // 展示が多く、同じ材質の小さな部品が数千個になるため、動いていない物をまとめて描く
  let batches = null;
  function* build() {
    const made = createLiveBatches({ root: group, exclude: cameraCutaways.flatMap(({ object, lower }) => [object, lower]), deferred: true });
    yield* made.steps();
    batches = made;
  }
  hooks.filter('render:frame', (draw, view) => () => {
    if (group.visible) batches?.update(view);
    return draw();
  });

  host.registries.register('room', AI_TEST_ROOM, {
    // AIルームは身体同士が柔らかく押し合う
    avatarCollision: 'soft',
    group, build, bounds: AI_TEST_BOUNDS,
    cameraCutaway: { parts: cameraCutaways },
    colliders: () => colliders, supports: () => colliders,
    ceilingAt: pos => {
      const underMezzanine = pos.z < z - 19.15 && pos.z > z - 26.45;
      return pos.y >= 3.72 || !underMezzanine ? 6.15 : 3.72;
    }
  });
  const gateApi = host.plugins.get('portal-gate');
  const portal = host.plugins.get('portal');
  const note = t('sample.portal.to');
  const entrance = gateApi.create({ color: 0x22d3ee, view: 'ai-test-room/portal-view', sign: { name: t('sample.portal.aiTest'), note } });
  entrance.position.set(AI_TEST_GATE.x, 0, AI_TEST_GATE.z);
  entrance.rotation.y = GATE.yaw;
  gardenGroup.add(entrance);
  const exit = gateApi.create({ color: 0x38bdf8, view: 'garden/portal-view', sign: { name: t('sample.portal.garden'), note } });
  exit.position.set(x, 0, z + 5);
  exit.rotation.y = Math.PI;
  group.add(exit);
  portal.add({ id: 'to-ai-test-room', rooms: ['garden', AI_TEST_ROOM], anchor: entrance,
    reach: 0.5, auto, teleport: true, name: t('sample.portal.aiTest'),
    destination: () => ({ x, z: z + 3.8 }), facing: () => Math.PI });
  portal.add({ id: 'ai-test-room-to-garden', rooms: [AI_TEST_ROOM, 'garden'], anchor: exit,
    reach: 0.5, auto, teleport: true, name: t('sample.portal.garden'),
    destination: () => ({ x: GARDEN.x + OUTSIDE.x, z: GARDEN.z + OUTSIDE.z }), facing: () => GATE.yaw });
  return seats;
}
