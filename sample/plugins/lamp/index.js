// サンプルのプラグイン「ランプ」。E キーで点け消しできるランプを置く。
// 共有する物の書き方の見本として、規則（Lamp）と見た目（LampView）を分けて書く。
// 点灯の状態は参加者全員で共有されるが、作者が通信を扱う必要はない。
import { EntityObject, ObjectView } from 'metaroom';
import * as THREE from 'three';
import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };

export const lang = { ja_jp, en_us };

export class Lamp extends EntityObject {
  static state = { on: true };
  static actions = {
    toggle: { label: (lamp) => (lamp.state.on ? 'lamp.off' : 'lamp.on') }
  };

  toggle() {
    this.state.on = !this.state.on;
  }
}

export class LampView extends ObjectView {
  constructor(lamp) {
    super(lamp);
    const metal = new THREE.MeshStandardMaterial({ color: 0x6f5a3a, metalness: 0.6, roughness: 0.4 });
    const part = (geometry, y) => {
      const mesh = new THREE.Mesh(geometry, metal);
      mesh.position.y = y;
      this.add(mesh);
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
      this.add(arm);
    }
    this.shadeMaterial = new THREE.MeshStandardMaterial({ color: 0xfef3c7, emissive: 0xfbbf24, side: THREE.DoubleSide });
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.23, 0.28, 32, 1, true), this.shadeMaterial);
    shade.position.y = 1.5;
    this.light = new THREE.PointLight(0xffd27a, 6, 6);
    this.light.position.y = 1.4;
    this.add(shade, this.light);
  }

  update() {
    const { on } = this.object.state;
    this.light.intensity = on ? 6 : 0;
    this.shadeMaterial.emissiveIntensity = on ? 1 : 0;
  }
}

export default function lampPlugin({ position, id = 'lamp' }) {
  return {
    id,
    setup(context) {
      const lamp = new Lamp();
      context.entities.place(id, lamp, { position, view: new LampView(lamp), label: 'lamp.name' });
      return { isOn: () => lamp.state.on, toggle: () => context.entities.perform(lamp, 'toggle') };
    }
  };
}
