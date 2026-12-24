import * as THREE from 'three';
import { Motion } from './motion.js';

// 物の見た目。this.object の状態を読んで描くだけで、状態は変えられない
export class ObjectView extends THREE.Group {
  constructor(object) {
    super();
    this.object = object;
  }
  update() {}
}

// World の物に View を対応付け、位置と向きを画面へ反映する
export class ViewLayer {
  #entries = new Map();

  // views: Map(物のクラス → View のクラス)。登録がなければ親クラスの View を使う
  constructor(world, scene, views) {
    for (const object of world.objects) {
      let type = object.constructor;
      while (type && !views.has(type)) type = Object.getPrototypeOf(type);
      if (!type) throw new Error(`${object.constructor.name} の View が登録されていません`);
      const view = new (views.get(type))(object);
      scene.add(view);
      this.#entries.set(object.id, { object, view, motion: new Motion(object.position) });
    }
  }
  corrected(differences) {
    for (const [id, difference] of Object.entries(differences)) this.#entries.get(id).motion.corrected(difference);
  }
  stepped() {
    for (const { object, motion } of this.#entries.values()) motion.stepped(object.position);
  }
  render(alpha, dt) {
    for (const { object, view, motion } of this.#entries.values()) {
      view.position.copy(motion.sample(alpha, dt));
      view.rotation.y = object.yaw;
      view.update(dt);
    }
  }
}
