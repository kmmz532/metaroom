import * as THREE from 'three';

// 物の見た目。this.object の状態を読んで描くだけで、状態は変えられない。
//   update(dt): 物の状態か位置が変わったフレームで呼ばれる。前回の update で状態を読んだ、ほかの物が変わったときも呼ばれる
//   animating(): 状態が変わらなくても毎フレーム update が必要な間、true を返す
//   playSound(sound): この物の位置で音を鳴らす。update で状態の変化を見つけたときに呼ぶ
//   button(part, action, value, { label, sound }): 部品（this の中のメッシュかグループ）を直接押せるようにする
export class ObjectView extends THREE.Group {
  constructor(object) {
    super();
    this.object = object;
    this.buttons = new Map(); // 部品 → { part, action, value, label, sound }
  }
  /**
   * 部品を直接押せるようにする。クリック・タップ・VRの光線で押すと、物の操作を実行する。
   * @template {THREE.Object3D} T
   * @param {T} part この見た目の中のメッシュかグループ
   * @param {string} action 物の static actions にある操作の名前
   * @param {*} [value] 操作に渡す値。押した時に値を返す関数でもよい
   * @param {{ label?: string, sound?: string | false }} [options] label: 案内に出す部品の名前 / sound: 押したときの音の名前か URL。false で鳴らさない
   * @returns {T} part
   */
  button(part, action, value = null, { label = '', sound = 'audio/click', ...unknown } = {}) {
    const names = Object.keys(unknown);
    if (names.length) throw new Error(`ObjectView.button: 知らない項目 ${names.join('・')} があります`);
    if (!part?.isObject3D) throw new TypeError('ObjectView.button: 部品は Mesh か Group にしてください');
    if (typeof action !== 'string' || !action) throw new TypeError('ObjectView.button: 操作の名前を指定してください');
    this.buttons.set(part, { part, action, value, label, sound });
    return part;
  }
  // node を含む部品
  buttonOf(node) {
    for (let at = node; at && at !== this; at = at.parent) if (this.buttons.has(at)) return this.buttons.get(at);
    return null;
  }
  // sound: 音の名前か URL。置く前と、audio プラグインがない場合は鳴らない
  playSound(sound) { this.soundOutput?.(sound); }
  /** 状態か位置が変わったとき、前回の update で読んだほかの物が変わったとき、または animating() が true の間は毎フレーム呼ばれる */
  update() {}
  /** 動き続ける見た目では、動いている間 true を返す */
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
