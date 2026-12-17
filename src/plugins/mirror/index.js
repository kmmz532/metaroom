// 鏡。周りの物とアバターを映す平らな面を作る（three.js の Reflector）。
// 1人称では自分のアバターを隠して描画するため、鏡の像は本体の描画より先に、アバターを表示した状態で描く。
// 見えている鏡ごとにシーンをもう一度描くため、離れた鏡・画面の外の鏡・表示していないエリアの鏡は描かない。
//
// options
//   quality: 選んでいないときの画質（off・low・standard・high。既定は、タッチ端末では low、ほかは standard）
//   distance: 映す距離（m。既定 12）。これより離れると、最後の像のままにする
//   prefPrefix: 設定を保存する名前の先頭に付ける文字列
// 戻り値の API
//   create({ width, height, frame }): 下端の中央を原点とし、+z を向いた鏡の Group を返す。frame は枠の色（null で枠なし）
//   quality(): 今の画質 / setQuality(画質)
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { loadPref, savePref } from '../../prefs.js';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

export const lang = { ja_jp, en_us };

// 像の長い辺の画素数と、縁を滑らかにするサンプル数
export const MIRROR_QUALITY = {
  off: null,
  low: { size: 512, samples: 0 },
  standard: { size: 1024, samples: 4 },
  high: { size: 2048, samples: 4 }
};
const isQuality = (value) => Object.hasOwn(MIRROR_QUALITY, value);
const FRAME = 0.05; // 枠の幅（m）

const isShown = (object) => {
  for (let o = object; o; o = o.parent) if (!o.visible) return false;
  return true;
};
const isTouch = () => globalThis.matchMedia?.('(pointer: coarse)').matches ?? false;

export default function mirror({ quality: initial, distance = 12, prefPrefix = '' } = {}) {
  return {
    id: 'mirror',
    lang,
    setup(context) {
      const { renderer, scene, hooks, t } = context;
      const key = `${prefPrefix}mirror-quality`;
      let quality = loadPref(key, initial ?? (isTouch() ? 'low' : 'standard'), isQuality, { share: 'mirror-quality' });
      const mirrors = new Set();
      const blank = new THREE.MeshStandardMaterial({ color: 0x9aa5ad, roughness: 0.4, metalness: 0.1 });
      const frustum = new THREE.Frustum();
      const matrix = new THREE.Matrix4();
      const eye = new THREE.Vector3();
      const at = new THREE.Vector3();

      function applyQuality({ surface, reflection, width, height }) {
        const level = MIRROR_QUALITY[quality];
        surface.material = level ? reflection : blank;
        const target = surface.getRenderTarget();
        if (!level) {
          target.dispose();
          return;
        }
        const scale = level.size / Math.max(width, height);
        if (target.samples !== level.samples) target.dispose();
        target.samples = level.samples;
        target.setSize(Math.round(width * scale), Math.round(height * scale));
      }

      function create({ width = 1, height = 2, frame = 0x5b4636 } = {}) {
        const group = new THREE.Group();
        // 色の重ね合わせは 0.5 で元の色のままになる
        const surface = new Reflector(new THREE.PlaneGeometry(width, height), { color: new THREE.Color(0.5, 0.5, 0.5) });
        surface.position.y = height / 2 + FRAME;
        const entry = { group, surface, width, height, reflection: surface.material, reflect: surface.onBeforeRender };
        // VR では目ごとにカメラが変わるため、Reflector の通常の手順（本体の描画の途中）で描く
        surface.onBeforeRender = (...args) => {
          if (renderer.xr.isPresenting && MIRROR_QUALITY[quality]) entry.reflect(...args);
        };
        group.add(surface);
        if (frame !== null) {
          const board = new THREE.Mesh(
            new THREE.BoxGeometry(width + FRAME * 2, height + FRAME * 2, 0.04),
            new THREE.MeshStandardMaterial({ color: frame, roughness: 0.6 })
          );
          board.position.set(0, height / 2 + FRAME, -0.025);
          group.add(board);
        }
        mirrors.add(entry);
        applyQuality(entry);
        return group;
      }

      function visibleMirrors(camera) {
        camera.updateWorldMatrix(true, false);
        eye.setFromMatrixPosition(camera.matrixWorld);
        frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        return [...mirrors].filter(({ surface }) => {
          if (!isShown(surface)) return false;
          surface.updateWorldMatrix(true, false);
          if (at.setFromMatrixPosition(surface.matrixWorld).distanceTo(eye) > distance) return false;
          return surface.worldToLocal(at.copy(eye)).z > 0 && frustum.intersectsObject(surface);
        });
      }
      function reflectAll(camera) {
        if (!MIRROR_QUALITY[quality] || renderer.xr.isPresenting || mirrors.size === 0) return;
        const visible = visibleMirrors(camera);
        if (visible.length === 0) return;
        const { player } = context;
        const root = player?.avatar.root;
        const shown = root?.visible;
        if (root && player.firstPerson() && hooks.check('view:avatar')) root.visible = true;
        try {
          for (const { reflect } of visible) reflect(renderer, scene, camera);
        } finally {
          if (root) root.visible = shown;
        }
      }
      // 影などの効果の内側で描き、鏡の中にも同じ明るさと影を付ける
      hooks.filter(
        'render:frame',
        (draw, camera) => () => {
          reflectAll(camera);
          return draw();
        },
        { priority: -100 }
      );

      function setQuality(value) {
        if (!isQuality(value)) return;
        quality = value;
        savePref(key, value);
        for (const entry of mirrors) applyQuality(entry);
      }
      hooks.filter('settings:quality', (items) => [
        ...items,
        {
          type: 'select',
          label: t('mirror.quality'),
          options: Object.fromEntries(Object.keys(MIRROR_QUALITY).map((id) => [id, t(`mirror.quality.${id}`)])),
          value: () => quality,
          set: setQuality
        }
      ]);
      context.onDispose(() => {
        for (const { group, surface, reflection } of mirrors) {
          group.removeFromParent();
          surface.getRenderTarget().dispose();
          reflection.dispose();
          for (const mesh of group.children) {
            mesh.geometry.dispose();
            if (mesh !== surface) mesh.material.dispose();
          }
        }
        mirrors.clear();
        blank.dispose();
      });
      return { create, quality: () => quality, setQuality };
    }
  };
}
