// サンプルのプラグイン「ランプ」。E キーで点け消しできるランプを置く。
// プラグインの書き方の見本として、次の3つを使う。
//   - interactable の登録先: 近づいたときに出す操作
//   - フック: 点け消しを知らせる（lamp:change）
//   - 共有状態: 参加者と点灯の状態を共有する（マルチプレイを組み込んだときに使う）
import * as THREE from 'three';
import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };

export const lang = { ja_jp, en_us };

export default function lamp({ scene, position, sharedKey = 'lamp' }) {
  return {
    id: 'lamp',
    setup(context) {
      const { t } = context;
      const group = new THREE.Group();
      group.position.copy(position);
      const metal = new THREE.MeshStandardMaterial({ color: 0x6f5a3a, metalness: 0.6, roughness: 0.4 });
      const part = (geometry, y) => {
        const mesh = new THREE.Mesh(geometry, metal);
        mesh.position.y = y;
        group.add(mesh);
      };
      part(new THREE.CylinderGeometry(0.15, 0.17, 0.03, 32), 0.015);
      part(new THREE.CylinderGeometry(0.03, 0.06, 0.05, 20), 0.055);
      part(new THREE.CylinderGeometry(0.014, 0.014, 1.5, 12), 0.8);
      part(new THREE.SphereGeometry(0.02, 12, 8), 1.66);
      // 笠を支える3本の腕
      for (let i = 0; i < 3; i++) {
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.14, 6), metal);
        arm.position.set(Math.cos((i * Math.PI * 2) / 3) * 0.07, 1.63, Math.sin((i * Math.PI * 2) / 3) * 0.07);
        arm.rotation.set(0, (-i * Math.PI * 2) / 3, Math.PI / 2);
        group.add(arm);
      }
      const shadeMaterial = new THREE.MeshStandardMaterial({ color: 0xfef3c7, emissive: 0xfbbf24, side: THREE.DoubleSide });
      const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.23, 0.28, 32, 1, true), shadeMaterial);
      shade.position.y = 1.5;
      const light = new THREE.PointLight(0xffd27a, 6, 6);
      light.position.y = 1.4;
      group.add(shade, light);
      scene.add(group);

      // 共有値は宣言形（shared.value）で持つ。表示の更新は onChange だけに書く
      const state = context.shared.value(sharedKey, {
        initial: true,
        validate: (v) => typeof v === 'boolean',
        onChange(next) {
          light.visible = next;
          shadeMaterial.emissiveIntensity = next ? 1 : 0;
          context.hooks.emit('lamp:change', next);
        }
      });
      const setOn = (next) => state.set(next);
      context.register('interactable', 'lamp', {
        action: () => ({
          target: group.position,
          reach: 1.6,
          verb: t(state.get() ? 'lamp.off' : 'lamp.on'),
          name: t('lamp.name'),
          run: () => setOn(!state.get())
        })
      });
      context.onDispose(() => scene.remove(group));
      return { isOn: () => state.get(), setOn };
    }
  };
}
