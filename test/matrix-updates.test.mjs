import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { trackMatrixUpdates } from '../src/world/matrix-updates.js';

// 同じ操作をした2つの場面で、行列が three.js の計算と一致するかを比べる
function pair() {
  const build = () => {
    const root = new THREE.Scene(), all = [root];
    for (let i = 0; i < 60; i++) {
      const node = i % 13 === 5 ? new THREE.PerspectiveCamera() : new THREE.Group();
      node.position.set(i % 7, i % 3, -i % 5);
      node.rotation.y = i;
      all[Math.floor(i / 3)].add(node);
      all.push(node);
    }
    return { root, all };
  };
  const plain = build(), tracked = build(), stop = trackMatrixUpdates(tracked.root);
  return {
    stop, tracked,
    step(change) {
      for (const { root, all } of [plain, tracked]) { change(all, root); root.updateMatrixWorld(); }
      plain.all.forEach((node, i) => assert.deepEqual(tracked.all[i].matrixWorld.elements, node.matrixWorld.elements, `${i}`));
    }
  };
}

test('動かす・親を替える・外して戻すなど、どの変化の後も three.js と同じ行列になる', () => {
  const { step } = pair();
  step(() => {});
  step(() => {});
  step((all) => { all[1].position.x += 2; });
  step((all) => { all[8].rotation.z = 1; all[20].scale.setScalar(2); });
  step((all) => { all[3].add(all[30]); });
  step((all) => { all[2].remove(all[7]); all[2].position.y = 9; });
  step((all) => { all[2].add(all[7]); });
  step((all) => { all[4].matrixAutoUpdate = false; all[4].position.x = 40; });
  step((all) => { all[4].matrixAutoUpdate = true; });
  step((all) => { all[9].matrixAutoUpdate = false; all[9].matrix.makeTranslation(1, 2, 3); all[9].matrixWorldNeedsUpdate = true; });
  step((all) => { all[5].position.z = 3; all[5].updateWorldMatrix(true, false); });
  step((all) => { all[1].position.x = 5; all[1].updateMatrix(); });
  step((all) => { all[6].matrixWorldAutoUpdate = false; all[1].position.x = 7; });
  step((all, root) => { root.position.x = 4; });
});

test('動かない物は計算し直さず、解除すると元に戻る', (t) => {
  const { stop, tracked, step } = pair();
  step(() => {});
  // ほかの処理が位置を尋ねても、計算し直す物は増えない
  tracked.all[59].updateWorldMatrix(true, false);
  const compose = t.mock.method(THREE.Matrix4.prototype, 'compose'), multiply = t.mock.method(THREE.Matrix4.prototype, 'multiplyMatrices');
  tracked.root.updateMatrixWorld();
  const cameras = tracked.all.filter(({ isCamera }) => isCamera), own = new Set();
  for (const camera of cameras) camera.traverse((node) => own.add(node));
  assert.equal(compose.mock.callCount(), own.size);
  assert.equal(multiply.mock.callCount(), own.size);
  stop();
  assert.equal(tracked.root.updateMatrixWorld, THREE.Object3D.prototype.updateMatrixWorld);
});

test('位置を一時的に変えた間に updateWorldMatrix() が呼ばれても、次の更新で正しい行列に戻る', () => {
  const scene = new THREE.Scene(), light = new THREE.Object3D(), child = new THREE.Object3D();
  scene.add(light);
  light.add(child);
  const stop = trackMatrixUpdates(scene);
  // 描画の間だけ 5 に動かす物（影の光源など）
  const draw = () => { light.position.x = 5; scene.updateMatrixWorld(); const seen = [light, child].map(({ matrixWorld }) => matrixWorld.elements[12]); light.position.x = 1; return seen; };
  assert.deepEqual(draw(), [5, 5]);
  scene.updateWorldMatrix(true, true);
  assert.equal(light.matrixWorld.elements[12], 1);
  assert.deepEqual(draw(), [5, 5]);
  stop();
});
