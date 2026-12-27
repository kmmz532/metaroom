import * as THREE from 'three';
import { installCodeLab } from '../ai-test-room/code-lab.js';
import { AI_TEST_ROOM, AI_TEST_ORIGIN } from '../ai-test-room/index.js';

export const CODE_LAB_ROOM = 'code-lab-room';
export const CODE_LAB_ORIGIN = { x: -27, z: 0 };
export const CODE_LAB_BOUNDS = {
  minX: CODE_LAB_ORIGIN.x + 19, maxX: CODE_LAB_ORIGIN.x + 37,
  minZ: CODE_LAB_ORIGIN.z - 9, maxZ: CODE_LAB_ORIGIN.z + 4
};

export function installCodeLabRoom(app, aiTestGroup, auto = true, localPlayer = null, install = installCodeLab) {
  const { host, scene, hooks, t, camera, invalidate } = app;
  const { x, z } = CODE_LAB_ORIGIN;
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);

  const wall = new THREE.MeshStandardMaterial({ color: 0x263746, roughness: 0.78 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x5de3c1, roughness: 0.55 });
  const floor = new THREE.MeshStandardMaterial({ color: 0x344b59, roughness: 0.92 });
  const colliders = [];
  const cameraCutaways = [];
  const box = (px, py, pz, width, height, depth, material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    mesh.position.set(px, py, pz);
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const wallBox = (px, py, pz, width, height, depth) => {
    const object = box(px, py, pz, width, height, depth, wall);
    const minY = py - height / 2;
    const lower = box(px, minY + 0.14, pz, width, 0.28, depth, wall);
    lower.visible = false;
    cameraCutaways.push({
      object, lower,
      bounds: {
        min: { x: px - width / 2, y: minY, z: pz - depth / 2 },
        max: { x: px + width / 2, y: py + height / 2, z: pz + depth / 2 }
      }
    });
    return object;
  };
  box(x + 28, -0.1, z - 2.5, 16, 0.2, 11.99, floor); // 端の面を壁の側面に重ねない
  wallBox(x + 28, 3, z - 8.5, 16, 6, 0.2);
  wallBox(x + 36, 1.5, z - 2.5, 0.2, 3, 12);
  wallBox(x + 28, 1.5, z + 3.5, 16, 3, 0.2);
  wallBox(x + 20, 1.5, z - 6.5, 0.2, 4, 4);
  wallBox(x + 20, 1.5, z + 1.5, 0.2, 4, 4);
  box(x + 28, 0.04, z - 8.36, 16, 0.08, 0.08, trim);
  for (const [px, pz, width, depth] of [
    [x + 28, z - 8.5, 16, 0.2], [x + 36, z - 2.5, 0.2, 12],
    [x + 28, z + 3.5, 16, 0.2], [x + 20, z - 6.5, 0.2, 4],
    [x + 20, z + 1.5, 0.2, 4]
  ]) colliders.push({
    minX: px - width / 2, maxX: px + width / 2,
    minZ: pz - depth / 2, maxZ: pz + depth / 2, topY: 3
  });

  host.registries.register('room', CODE_LAB_ROOM, {
    // Code Lab は身体同士が硬くぶつかる（すり抜けられない）
    avatarCollision: 'hard',
    group, bounds: CODE_LAB_BOUNDS,
    cameraCutaway: { parts: cameraCutaways },
    colliders: () => colliders, supports: () => colliders,
    ceilingAt: () => 6
  });
  install({
    x, z, group, hooks, host, context: host, app, scene, localPlayer, camera, invalidate,
    storageKey: 'metaroom.code-lab-room'
  });

  const gateApi = host.plugins.get('portal-gate');
  const portal = host.plugins.get('portal');
  const note = t('sample.portal.to');
  const entrance = gateApi.create({
    color: 0x5de3c1,
    sign: { name: t('sample.portal.aiTest'), note }
  });
  entrance.position.set(x + 20, 0, z - 2.5);
  entrance.rotation.y = -Math.PI / 2;
  group.add(entrance);

  const exit = gateApi.create({
    color: 0x5de3c1,
    sign: { name: t('sample.portal.codeLab'), note }
  });
  exit.position.set(AI_TEST_ORIGIN.x + 22, 0, AI_TEST_ORIGIN.z - 2.5);
  exit.rotation.y = Math.PI / 2;
  aiTestGroup.add(exit);

  portal.add({
    id: 'ai-test-room-to-code-lab', rooms: [AI_TEST_ROOM, CODE_LAB_ROOM],
    anchor: exit, reach: 0.5, auto, teleport: true,
    name: t('sample.portal.codeLab'),
    destination: () => ({ x: x + 22, z: z - 2.5 }),
    facing: () => -Math.PI / 2
  });
  portal.add({
    id: 'code-lab-to-ai-test-room', rooms: [CODE_LAB_ROOM, AI_TEST_ROOM],
    anchor: entrance, reach: 0.5, auto, teleport: true,
    name: t('sample.portal.aiTest'),
    destination: () => ({ x: AI_TEST_ORIGIN.x + 20, z: AI_TEST_ORIGIN.z - 2.5 }),
    facing: () => Math.PI / 2
  });
  return { group, bounds: CODE_LAB_BOUNDS, colliders, codeLab: true };
}
