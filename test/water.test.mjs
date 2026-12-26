import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import * as THREE from 'three';
import { createReflectiveSurface, screenBounds } from '../src/plugins/water/reflective-surface.js';

registerHooks({
  load: (url, context, next) => next(url, url.endsWith('.json') ? { ...context, importAttributes: { type: 'json' } } : context)
});
const { default: water } = await import('../src/plugins/water/index.js');
const { createPluginHost } = await import('../src/plugins.js');

function setup({ interval = 2, z = 5 } = {}) {
  const drawn = [];
  const renderer = {
    xr: { enabled: false },
    shadowMap: {},
    state: { buffers: { depth: { setMask() {} } } },
    getRenderTarget: () => null,
    setRenderTarget() {},
    getDrawingBufferSize: (target) => target.set(960, 540),
    render: (_scene, view) => drawn.push({ kind: view.userData.refractor ? 'refraction' : 'reflection', view: view.clone() })
  };
  const budget = { run: (draw) => (draw(), true) };
  const surface = createReflectiveSurface({
    radius: 1.45, color: 0xffffff, size: 256, normals: [new THREE.Texture(), new THREE.Texture()], distance: 18, interval, flowSpeed: 0.035, budget
  });
  const { mesh } = surface;
  mesh.rotation.x = -Math.PI / 2;
  mesh.updateMatrixWorld();
  const camera = new THREE.PerspectiveCamera(60, 960 / 540, 0.05, 100);
  camera.position.set(0.7, 1.6, z);
  camera.lookAt(0.4, 0.5, 0);
  camera.updateMatrixWorld();
  const frame = () => {
    drawn.length = 0;
    mesh.onBeforeRender(renderer, null, camera);
    return drawn.map(({ kind }) => kind);
  };
  return { surface, mesh, camera, drawn, frame };
}

test('初回は映り込みと屈折の両方を描き、以後は1フレームに片方ずつ描く', () => {
  const { frame, mesh } = setup();
  assert.deepEqual(frame(), ['reflection', 'refraction']);
  assert.deepEqual([frame(), frame(), frame()], [['reflection'], ['refraction'], ['reflection']]);
  assert.equal(mesh.visible, true);
});

test('遠い水面は、12フレームで両方を一巡する', () => {
  const { frame } = setup({ z: 25 });
  frame();
  const frames = Array.from({ length: 12 }, frame);
  assert.deepEqual(frames.flat(), ['reflection', 'refraction']);
});

test('interval が1なら、毎フレーム両方を描く', () => {
  const { frame } = setup({ interval: 1 });
  assert.deepEqual([frame(), frame()], [['reflection', 'refraction'], ['reflection', 'refraction']]);
});

test('水面の各点は、像を描いたカメラでの投影と同じ位置を参照する', () => {
  const { mesh, drawn, frame } = setup();
  frame();
  for (const { kind, view } of drawn) {
    const matrix = mesh.material.uniforms[`${kind}Matrix`].value;
    for (const [x, y] of [[0, 0], [1.45, 0], [0, -1.45], [-1, 1]]) {
      const local = new THREE.Vector4(x, y, 0, 1);
      const uv = local.clone().applyMatrix4(matrix);
      const clip = local.applyMatrix4(mesh.matrixWorld).applyMatrix4(view.matrixWorldInverse).applyMatrix4(view.projectionMatrix);
      assert.ok(Math.abs(uv.x / uv.w - (clip.x / clip.w + 1) / 2) < 1e-6, kind);
      assert.ok(Math.abs(uv.y / uv.w - (clip.y / clip.w + 1) / 2) < 1e-6, kind);
      assert.ok(uv.x / uv.w >= 0 && uv.x / uv.w <= 1 && uv.y / uv.w >= 0 && uv.y / uv.w <= 1, kind);
    }
  }
});

test('水面から離れた画面内の物は、像の描画の対象から外れる', () => {
  const { camera, drawn, frame } = setup({ z: 10 });
  frame();
  const sees = (view, point) => new THREE.Frustum()
    .setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse)).containsPoint(point);
  const side = new THREE.Vector3(6, -0.1, 0);
  assert.equal(sees(camera, side), true);
  const { view } = drawn.find(({ kind }) => kind === 'refraction');
  assert.equal(sees(view, side), false);
  assert.equal(sees(view, new THREE.Vector3(0, -0.1, 0)), true);
});

test('水面が画面の外か後ろにあれば描かず、足元をまたぐ水面は画面全体を範囲とする', () => {
  const { camera, mesh, frame } = setup();
  const look = (position, target) => {
    camera.position.set(...position);
    camera.lookAt(...target);
    camera.updateMatrixWorld();
  };
  look([0, 1.6, 10], [-20, 1.6, 5]); // 横
  assert.equal(screenBounds(camera, mesh.matrixWorld, 1.45), null);
  assert.deepEqual(frame(), []);
  look([0, 1.6, 10], [0, 1.6, 20]); // 後ろ
  assert.equal(screenBounds(camera, mesh.matrixWorld, 1.45), null);
  assert.deepEqual(frame(), []);
  look([0, 0.5, 0], [0, 0.4, -1]);
  assert.deepEqual(screenBounds(camera, mesh.matrixWorld, 1.45), { minX: -1, maxX: 1, minY: -1, maxY: 1 });
});

test('画質を変えると、前の水面の描画先を解放する', (t) => {
  const release = t.mock.method(THREE.RenderTarget.prototype, 'dispose');
  const host = createPluginHost({ t: (key) => key });
  host.use(water({ quality: 'high' }));
  const api = host.plugins.get('water');
  const group = api.create({ radius: 1 });
  api.setQuality('low');
  assert.equal(release.mock.callCount(), 2);
  assert.equal(group.children.length, 1);
  assert.equal(group.children[0].material.isMeshPhysicalMaterial, true);
});
