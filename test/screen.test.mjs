import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import * as THREE from 'three';
import { createPluginHost } from '../src/plugins.js';
import { createEntityService } from '../src/world/entity/entity-service.js';
import { TICK } from '../src/world/entity/entity-world.js';
import screen, { projectQuad } from '../src/plugins/screen/index.js';
import { isHtmlOcclusionBlocker, collectHtmlOcclusionBlockers, withHtmlOcclusionMaterialsDoubleSided } from '../src/plugins/screen/surface.js';

const element = () => ({ style: {}, append() {}, setAttribute() {}, remove() {} });
const saved = {};
beforeEach(() => {
  for (const key of ['document', 'window', 'HTMLVideoElement']) saved[key] = globalThis[key];
  globalThis.window = { innerWidth: 800, innerHeight: 600 };
  globalThis.HTMLVideoElement = class {};
  globalThis.document = {
    body: element(),
    createElement: (tag) =>
      tag === 'video'
        ? Object.assign(element(), {
            paused: false,
            play: async () => {},
            pause() {
              this.paused = true;
            }
          })
        : element()
  };
});
afterEach(() => Object.assign(globalThis, saved));

const setup = () => {
  const camera = new THREE.PerspectiveCamera();
  const services = { render: { camera } };
  const host = createPluginHost(services);
  const scene = new THREE.Group();
  services.entities = createEntityService({ hooks: host.hooks, registries: host.registries, scene, player: () => null });
  host.use(screen({ sharedUrls: true }));
  const object = new THREE.Group();
  const apply = host.registries.of('object-trait').get('screen').apply;
  apply({ id: 'tv', value: { width: 2, height: 1 }, object });
  return {
    host, api: host.plugins.get('screen'), entities: services.entities, tick: () => host.hooks.emit('simulation:tick', TICK),
    shared: () => services.entities.get('screen.tv').state.url
  };
};

test('画面を閉じると、共有する URL も消える', () => {
  const { api, shared, tick } = setup();
  api.showUrl('tv', 'https://example.com/a');
  tick();
  assert.equal(shared(), 'https://example.com/a');
  api.clear('tv');
  tick();
  assert.equal(shared(), null);
});

test('ほかの参加者が開いた URL を映し、閉じたら閉じる', () => {
  const { host, api, entities, tick } = setup();
  const events = [];
  host.hooks.on('screen:url', (e) => events.push(e.url));
  entities.perform('screen.tv', 'show', 'https://example.com/a');
  tick();
  assert.ok(api.get('tv').element);
  entities.perform('screen.tv', 'show', null);
  tick();
  assert.equal(api.get('tv').element, null);
  assert.deepEqual(events, ['https://example.com/a', null]);
});

test('MediaStream 用に作った video と材質を、閉じるときに片付ける', () => {
  const { api } = setup();
  const video = api.showVideo('tv', { stream: true });
  let disposed = false;
  api.get('tv').mesh.material.addEventListener('dispose', () => {
    disposed = true;
  });
  api.clear('tv');
  assert.equal(video.srcObject, null);
  assert.equal(video.paused, true);
  assert.equal(disposed, true);
});

test('カメラが別の物の子でも、ワールド座標で表裏を判定する', () => {
  const camera = new THREE.PerspectiveCamera();
  const rig = new THREE.Group();
  rig.add(camera);
  rig.position.z = 3;
  rig.updateMatrixWorld(true);
  const mesh = new THREE.Object3D();
  assert.ok(projectQuad(mesh, [1, 1], camera, { width: 800, height: 600 }));
});


test('HTML遮蔽レイは室内側からの壁の裏面も検出し、マテリアル設定を復元する', () => {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(2, 2, 2),
    new THREE.MeshBasicMaterial({ side: THREE.FrontSide })
  );
  mesh.updateMatrixWorld(true);
  const raycaster = new THREE.Raycaster(
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(1, 0, 0)
  );
  assert.equal(raycaster.intersectObject(mesh).length, 0);
  const hits = withHtmlOcclusionMaterialsDoubleSided([mesh], () => raycaster.intersectObject(mesh));
  assert.ok(hits.length > 0);
  assert.equal(mesh.material.side, THREE.FrontSide);
});

test('HTML遮蔽は既定で薄い透過物を無視し、Code Lab設定時は遮蔽対象に含める', () => {
  const translucent = [{ transparent: true, opacity: 0.5 }];
  assert.equal(isHtmlOcclusionBlocker(translucent), false);
  assert.equal(isHtmlOcclusionBlocker(translucent, true), true);
  assert.equal(isHtmlOcclusionBlocker([{ transparent: false }]), true);
});

test('HTML遮蔽は部屋外にあるアバターも対象にし、非表示ルートと画面自身を除外する', () => {
  const room = new THREE.Group();
  const avatarRoot = new THREE.Group();
  const hiddenRoot = new THREE.Group();
  hiddenRoot.visible = false;
  const roomMesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const avatarMesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5 }));
  const hiddenMesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const screenRoot = new THREE.Group();
  const screenMesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  room.add(roomMesh, screenRoot);
  screenRoot.add(screenMesh);
  avatarRoot.add(avatarMesh);
  hiddenRoot.add(hiddenMesh);

  const blockers = collectHtmlOcclusionBlockers(
    [room, avatarRoot, hiddenRoot, avatarRoot],
    screenRoot,
    true
  );
  assert.deepEqual(blockers, [roomMesh, avatarMesh]);
});
