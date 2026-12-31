// 描画の負荷を減らす。部屋の作り方は変えずに、登録するだけで働く。
//   光源: 点光源は、画面に写る面の1画素ごとに数だけ計算する。画面に効く近い物から lights 個だけを計算する
//   行列: 位置の計算を、動いた物だけにする（matrix-updates.js）。常に働く
//   まとめ描き: 動いていない部品をまとめて描き、描画の回数を減らす（live-batch.js）。動いた部品は、まとめから自動で外れる
//
// options
//   lights: 同時に計算する点光源の数（既定 8。Infinity で制限しない）
//   batch: まとめ描きをするか（既定 true）
//   rooms: addRoom の部屋のうち、出入口からも見えない部屋の中身を描かない（room-culling.js。既定 true）
//   delay: 起動からまとめ始めるまでの時間（秒。既定 3）。モデルの読み込みを待つ
// 戻り値の API
//   stats(): { lights: { all, used }, batches, sources, rooms: { rooms, hidden } }
import * as THREE from 'three';
import { createLiveBatches } from '../../live-batch.js';
import { BATCHED_LAYER } from '../../mesh-ray.js';
import { trackMatrixUpdates } from '../../world/matrix-updates.js';
import { createRoomCulling } from '../../world/room-culling.js';
import { ObjectView } from '../../world/entity/object-view.js';

const RESCAN = 60; // 光源を探し直す間隔（フレーム）
const STEP_MS = 3; // まとめる処理に、1フレームで使う時間の目安
const VIEW_MESHES = 8; // これより部品の少ない物は、まとめない

// 点光源を選ぶ。計算する数を一定に保つと、シェーダーを作り直さずに済む
export function createLightBudget({ scene, max }) {
  const frustum = new THREE.Frustum(), matrix = new THREE.Matrix4(), eye = new THREE.Vector3(), sphere = new THREE.Sphere();
  let lights = [], wait = 0, used = 0;
  const shown = (object) => {
    for (let at = object; at; at = at.parent) if (!at.visible) return false;
    return true;
  };
  // 小さいほど先に選ぶ。光の届く範囲が画面に入る物を、範囲の端までの近さで並べる
  const rank = (light) => {
    sphere.center.setFromMatrixPosition(light.matrixWorld);
    sphere.radius = light.distance || Infinity;
    if (light.intensity <= 0) return Infinity;
    const gap = sphere.radius === Infinity ? -Infinity : sphere.center.distanceTo(eye) - sphere.radius;
    return sphere.radius === Infinity || frustum.intersectsSphere(sphere) ? gap : 1e6 + gap;
  };
  return {
    update(camera) {
      if (wait-- <= 0) {
        wait = RESCAN;
        lights = [];
        scene.traverse((object) => { if (object.isPointLight) lights.push(object); });
      }
      const all = lights.filter(shown);
      used = Math.min(max, all.length);
      eye.setFromMatrixPosition(camera.matrixWorld);
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, matrix.copy(camera.matrixWorld).invert()));
      const order = all.map((light) => {
        light.updateWorldMatrix(true, false);
        return { light, score: rank(light) };
      }).sort((a, b) => (a.score === b.score ? 0 : a.score - b.score));
      order.forEach(({ light }, k) => light.layers.set(k < max ? 0 : BATCHED_LAYER));
    },
    stats: () => ({ all: lights.length, used }),
    dispose() { for (const light of lights) light.layers.set(0); }
  };
}

export default function lightweight({ lights = 8, batch = true, rooms = true, delay = 3 } = {}) {
  if (!(lights === Infinity || (Number.isInteger(lights) && lights > 0))) throw new TypeError('lightweight: lights は1以上の整数か Infinity で指定してください');
  return {
    id: 'lightweight',
    setup(context) {
      const { scene, camera: mainCamera, prepareShaders } = context.render;
      const budget = lights === Infinity ? null : createLightBudget({ scene, max: lights });
      const stopTracking = trackMatrixUpdates(scene);
      const culling = rooms ? createRoomCulling({ root: scene }) : null;
      const groups = []; // { root, batches, steps }
      const started = new Set();
      let clock = 0, last = performance.now();

      const roomGroups = () => (context.player ? context.registry('room').entries() : []).map(([, room]) => room.group).filter(Boolean);
      // 参加者と、物の見た目と、ほかの部屋は、それぞれ別に扱う。壁や天井は、カメラとの間に入って隠れたときに、まとめから自動で外れる
      function start(root) {
        started.add(root);
        const others = new Set(roomGroups()), views = [], exclude = [], { player } = context;
        const keep = (node) => {
          if (node !== root && (others.has(node) || node === player?.group || node.children.some(({ isSkinnedMesh }) => isSkinnedMesh))) return node.traverse((part) => { if (part.isMesh) exclude.push(part); });
          if (node instanceof ObjectView && node !== root) {
            let count = 0;
            node.traverse((part) => { if (part.isMesh) { exclude.push(part); count++; } });
            if (count >= VIEW_MESHES) views.push(node);
            return;
          }
          node.children.forEach(keep);
        };
        keep(root);
        for (const target of [root, ...views]) {
          const batches = createLiveBatches({ root: target, exclude: target === root ? exclude : [], deferred: true, prepare: prepareShaders, zoneOf: culling?.zoneOf });
          groups.push({ root: target, batches, steps: batches.steps() });
        }
      }
      const shown = (object) => {
        for (let at = object; at; at = at.parent) if (!at.visible) return false;
        return true;
      };

      context.hooks.filter('render:frame', (draw, view = mainCamera) => () => {
        culling?.settle();
        budget?.update(view);
        const now = performance.now();
        clock += Math.min(0.1, (now - last) / 1000);
        last = now;
        if (batch && clock > delay) {
          if (!started.has(scene)) start(scene);
          for (const group of roomGroups()) if (group.visible && !started.has(group)) start(group);
          // 組み立ては、1フレームに STEP_MS を目安に進める
          const pending = groups.find(({ root, steps }) => steps && shown(root));
          const until = now + STEP_MS;
          while (pending?.steps && performance.now() < until) {
            const { done, value } = pending.steps.next();
            if (done) pending.steps = null;
            if (value === 'wait') break;
          }
          for (const { root, batches, steps } of groups) if (!steps && shown(root)) batches.update(view);
        }
        return draw();
      }, { priority: 900 }); // 効果や鏡の描画より外側で、1フレームに1度だけ

      context.onDispose(() => {
        budget?.dispose();
        stopTracking();
        culling?.dispose();
        for (const { batches } of groups) batches.dispose();
      });
      return {
        stats() {
          const all = groups.map(({ batches }) => batches.stats()), sum = (key) => all.reduce((total, each) => total + each[key], 0);
          return { lights: budget?.stats() ?? null, batches: sum('batches'), sources: sum('sources'), rooms: culling?.stats() ?? null };
        }
      };
    }
  };
}
