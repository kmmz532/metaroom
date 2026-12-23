// 水面。池や噴水の水面を作る。画質が「高」なら周りを映して揺らぎ（three.js の Water2）、
// 「低」なら法線マップを流すだけの軽い面にする。設定画面の画質から選び、すぐに反映する。
// 映す水面は、近くでは interval フレーム（既定2）に1回、distance（既定 18 m）より離れると12フレームに1回だけ映し直す。
// 映り込みと屈折はそれぞれ場面をもう一度描くため、毎フレーム映すと描画呼び出しが約3倍になる。
// 遅い端末では、映し直すのにかかった時間に応じて間隔をさらに空ける（redraw-budget.js）。波は間隔に関わらず毎フレーム流す。
//
// options
//   quality: 選んでいないときの画質（auto・low・high。既定 auto は、マウスの端末では high、ほかは low）
//   distance: 近くとみなす距離（m）/ interval: 近くで映し直す間隔（フレーム）/ prefPrefix: 設定を保存する名前の先頭に付ける文字列
// 戻り値の API
//   create({ radius, color }): 中心が原点で上（+Y）を向いた円い水面の Group を返す
//   quality(): 今の画質 / setQuality(画質)
import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water2.js';
import { choicePref } from '../../prefs.js';
import { createRedrawBudget } from '../../redraw-budget.js';
import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };

export const lang = { ja_jp, en_us };

const QUALITIES = ['auto', 'low', 'high'];
// Water2 の波の周期（Water2.js の cycle と同じ）
const CYCLE = 0.15;
const FLOW_SPEED = 0.035;
const finePointer = () => globalThis.matchMedia?.('(pointer: fine)').matches ?? false;

// 継ぎ目なく並ぶ法線マップ。外部の素材に頼らない
function rippleNormals(phase) {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const u = (i / n) * Math.PI * 2;
      const v = (j / n) * Math.PI * 2;
      const dx = 0.12 * Math.cos(3 * u + 2 * v + phase) + 0.06 * Math.cos(7 * u - 4 * v);
      const dy = 0.1 * Math.sin(2 * u - 3 * v + phase) + 0.05 * Math.sin(4 * u + 7 * v);
      const k = (j * n + i) * 4;
      data[k] = Math.round((dx * 0.5 + 0.5) * 255);
      data[k + 1] = Math.round((dy * 0.5 + 0.5) * 255);
      data[k + 2] = Math.round((Math.sqrt(1 - dx * dx - dy * dy) * 0.5 + 0.5) * 255);
      data[k + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, n, n);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export default function water({ quality: initial = 'auto', distance = 18, interval = 2, prefPrefix = '' } = {}) {
  return {
    id: 'water',
    lang,
    setup(context) {
      const { hooks, t } = context;
      const key = `${prefPrefix}water-quality`;
      const setting = choicePref({
        hooks,
        name: key,
        choices: QUALITIES,
        fallback: initial,
        label: () => t('water.quality'),
        optionLabel: (id) => t(`water.quality.${id}`),
        onChange: () => {
          for (const entry of surfaces) build(entry);
        }
      });
      const quality = () => setting.get();
      const reflective = () => quality() === 'high' || (quality() === 'auto' && finePointer());
      const normals = [rippleNormals(0), rippleNormals(2.1)];
      const surfaces = new Set();

      function lowSurface(radius) {
        const normalMap = normals[0].clone();
        normalMap.repeat.set(3, 3);
        const mesh = new THREE.Mesh(
          new THREE.CircleGeometry(radius, 48),
          new THREE.MeshPhysicalMaterial({ color: 0x79a8b0, roughness: 0.22, metalness: 0, clearcoat: 0.8, normalMap, normalScale: new THREE.Vector2(0.65, 0.65) })
        );
        mesh.onBeforeRender = () => {
          const time = performance.now() * 0.000035;
          normalMap.offset.set(time % 1, (time * 0.4) % 1);
        };
        return mesh;
      }

      function highSurface(radius, color) {
        const size = quality() === 'high' ? 512 : 256;
        const mesh = new Water(new THREE.CircleGeometry(radius, 48), {
          color, scale: 0.8, flowSpeed: FLOW_SPEED, reflectivity: 0.025, flowDirection: new THREE.Vector2(1, 0.4),
          textureWidth: size, textureHeight: size, normalMap0: normals[0], normalMap1: normals[1]
        });
        const render = mesh.onBeforeRender;
        const self = new THREE.Vector3();
        const eye = new THREE.Vector3();
        // renderer.info.render.frame は映り込みの描画でも進むため、この水面を描いた回数で数える
        let frame = 0;
        let last;
        const budget = createRedrawBudget();
        const flow = mesh.material.uniforms.config.value;
        // Water2 は映し直すときだけ波を進めるため、時刻から求めた値で置き換える
        const advance = () => {
          flow.x = ((performance.now() / 1000) * FLOW_SPEED) % CYCLE;
          flow.y = (flow.x + CYCLE / 2) % CYCLE;
        };
        mesh.onBeforeRender = function (renderer, scene, camera, ...args) {
          frame++;
          this.getWorldPosition(self);
          camera.getWorldPosition(eye);
          const every = self.distanceToSquared(eye) > distance * distance ? 12 : interval;
          if (last === undefined || frame - last >= every) {
            if (budget.run(() => render.call(this, renderer, scene, camera, ...args))) last = frame;
          }
          advance();
        };
        return mesh;
      }

      function dispose(mesh) {
        mesh.geometry.dispose();
        if (mesh.isWater) {
          // Water2 は映り込みと屈折の描画先を子に持つ
          for (const child of mesh.children) child.getRenderTarget?.().dispose();
        }
        mesh.material.dispose();
      }

      function build(entry) {
        if (entry.mesh) {
          dispose(entry.mesh);
          entry.mesh.removeFromParent();
        }
        entry.mesh = reflective() ? highSurface(entry.radius, entry.color) : lowSurface(entry.radius);
        entry.mesh.rotation.x = -Math.PI / 2;
        entry.group.add(entry.mesh);
      }

      function create({ radius = 1, color = 0xb5d1d2 } = {}) {
        const entry = { group: new THREE.Group(), radius, color, mesh: null };
        build(entry);
        surfaces.add(entry);
        return entry.group;
      }

      context.onDispose(() => {
        for (const entry of surfaces) {
          dispose(entry.mesh);
          entry.group.removeFromParent();
        }
        surfaces.clear();
        for (const texture of normals) texture.dispose();
      });
      return { create, quality, setQuality: setting.set };
    }
  };
}
