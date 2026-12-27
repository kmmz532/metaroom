import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import * as THREE from 'three';

registerHooks({
  load: (url, context, next) => next(url, url.endsWith('.json') ? { ...context, importAttributes: { type: 'json' } } : context)
});
const { default: mirror } = await import('../src/plugins/mirror/index.js');
const { createPluginHost } = await import('../src/plugins.js');

function setup() {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  root.visible = false; // 1人称
  const drawn = [];
  const renderer = {
    xr: { isPresenting: false, enabled: false },
    shadowMap: {},
    state: { buffers: { depth: { setMask() {} } } },
    getRenderTarget: () => null,
    setRenderTarget() {},
    render: () => drawn.push(root.visible)
  };
  const host = createPluginHost({ render: { scene, renderer }, t: (key) => key, player: { avatar: { root }, firstPerson: () => true } });
  host.use(mirror({ quality: 'standard' }));
  const api = host.plugins.get('mirror');
  const group = api.create({ width: 1, height: 2 });
  scene.add(group);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.02, 30);
  camera.position.set(0, 1, 2);
  const frame = () => host.hooks.applyFilters('render:frame', () => {}, camera)();
  return { host, api, group, camera, root, drawn, frame, renderer, scene };
}

test('1人称でも、鏡の中だけに自分のアバターを映す', () => {
  const { root, drawn, frame } = setup();
  frame();
  assert.deepEqual(drawn, [true]);
  assert.equal(root.visible, false);
});

test('見えない鏡は描かない', () => {
  const { group, camera, drawn, frame } = setup();
  group.visible = false;
  frame();
  group.visible = true;
  camera.position.z = -2; // 裏側
  frame();
  camera.position.z = 13; // 遠い
  frame();
  camera.position.z = 2;
  camera.rotation.y = Math.PI; // 画面の外
  frame();
  assert.equal(drawn.length, 0);
});

test('VRでも、離れた鏡は描かない', () => {
  const { group, camera, drawn, renderer, scene } = setup();
  renderer.xr.isPresenting = true;
  const [surface] = group.children;
  for (const z of [2, 13]) {
    camera.position.z = z;
    camera.updateMatrixWorld();
    scene.updateMatrixWorld();
    surface.onBeforeRender(renderer, scene, camera);
  }
  assert.equal(drawn.length, 1);
});

test('画質で像の大きさを変え、off では描かない', () => {
  const { host, api, group, drawn, frame } = setup();
  const target = group.children[0].getRenderTarget();
  assert.deepEqual([target.width, target.height, target.samples], [512, 1024, 4]);
  const [item] = host.hooks.applyFilters('settings:quality', []);
  item.set('low');
  assert.deepEqual([target.width, target.height, target.samples], [256, 512, 0]);
  item.set('off');
  frame();
  assert.equal(drawn.length, 0);
  assert.equal(api.quality(), 'off');
});
