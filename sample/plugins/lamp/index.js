// サンプルのプラグイン「ランプ」。E キーで点け消しできるランプを置く。
// プラグインの書き方の見本として、次の3つを使う。
//   - interactable の登録先: 近づいたときに出す操作
//   - フック: 点け消しを知らせる（lamp:change）
//   - 共有状態: 参加者と点灯の状態を共有する（マルチプレイを組み込んだときに使う）
import * as THREE from 'three';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

export const lang = { ja_jp, en_us };

export default function lamp({ scene, position, sharedKey = 'lamp' }) {
  return {
    id: 'lamp',
    setup(context) {
      const { t } = context;
      let on = true;
      const group = new THREE.Group();
      group.position.copy(position);
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.03, 1.4),
        new THREE.MeshStandardMaterial({ color: 0x374151 })
      );
      pole.position.y = 0.7;
      const shadeMaterial = new THREE.MeshStandardMaterial({ color: 0xfef3c7, emissive: 0xfbbf24 });
      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.3, 24, 1, true), shadeMaterial);
      shade.position.y = 1.5;
      const light = new THREE.PointLight(0xffd27a, 6, 6);
      light.position.y = 1.4;
      group.add(pole, shade, light);
      scene.add(group);

      function setOn(next) {
        on = next;
        light.visible = on;
        shadeMaterial.emissiveIntensity = on ? 1 : 0;
        context.emit('lamp:change', on);
      }
      context.register('interactable', 'lamp', {
        action: () => ({
          target: group.position,
          reach: 1.6,
          verb: t(on ? 'lamp.off' : 'lamp.on'),
          name: t('lamp.name'),
          run: () => setOn(!on)
        })
      });
      context.shared.define(sharedKey, { read: () => on, apply: setOn, validate: (v) => typeof v === 'boolean' });
      context.onDispose(() => scene.remove(group));
      return { isOn: () => on, setOn };
    }
  };
}
