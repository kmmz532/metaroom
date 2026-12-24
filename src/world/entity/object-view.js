import * as THREE from 'three';

// 物の見た目。this.object の状態を読んで描くだけで、状態は変えられない。
//   update(dt): 物の状態か位置が変わったフレームで呼ばれる
//   animating(): 状態が変わらなくても毎フレーム update が必要な間、true を返す
export class ObjectView extends THREE.Group {
  constructor(object) {
    super();
    this.object = object;
  }
  update() {}
  animating() { return false; }
  // 取り除くとき。この View だけが使う形状と素材を解放する
  dispose() {
    this.traverse((node) => {
      node.geometry?.dispose();
      for (const material of [node.material].flat()) {
        material?.map?.dispose();
        material?.dispose();
      }
    });
  }
}
