import * as THREE from 'three';
import { FEATURES } from '../features.js';

// 物の見た目。this.object の状態を読んで描くだけで、状態は変えられない。
//   update(dt): 物の状態か位置が変わったフレームで呼ばれる。前回の update で状態を読んだ、ほかの物が変わったときも呼ばれる
//   animating(): 毎フレーム update が必要な間、true を返す。省略すると、update で部品が変化し続ける間だけ自動で続ける
//   playSound(sound, { range }): この物の位置で音を鳴らす。update で状態の変化を見つけたときに呼ぶ
//   loopSound(sound, { volume, rate, range }): 音を鳴らし続ける。動く間、update で音量と高さを変える（モーター・走行音）
//   button(part, action, value, { label, sound, wheel }): 部品（this の中のメッシュかグループ）を直接押せるようにする
//   solid(part, { top }): 部品を通り抜けられないようにする。台や棚など。この物の操作は遮らない。
//     物が動くと、上に立つ人も一緒に動く（電車・昇降機・回る台）
//   seat(part, { yaw, count }): 部品に座れるようにする。物が動くと、座った人も一緒に動く
//   interior({ size, at }): 人が入る中の範囲。中にいる間、3人称のカメラを範囲の外へ出さない（車内・かごの中）
export class ObjectView extends THREE.Group {
  constructor(object) {
    super();
    this.object = object;
    this.buttons = new Map(); // 部品 → { part, action, value, label, sound, wheel }
    this.solids = new Map(); // 部品 → { top }
    this.seatParts = new Map(); // 部品 → 座席の指定（features.js の seat）
    this.interiors = []; // { size, at }
    this.loops = new Set(); // 鳴らし続けている音の名前
  }
  /**
   * 部品を直接押せるようにする。クリック・タップ・VRの光線で押すと、物の操作を実行する。
   * @template {THREE.Object3D} T
   * @param {T} part この見た目の中のメッシュかグループ
   * @param {string} action 物の static actions にある操作の名前
   * @param {*} [value] 操作に渡す値。押した時に値を返す関数でもよい
   * @param {{ label?: string, sound?: string | false, wheel?: string | true }} [options] label: 案内に出す部品の名前 / sound: 押したときの音の名前か URL。false で鳴らさない
   *   wheel: 部品を見ながらホイールを回したときの操作。操作の名前なら、下へ回すと 1、上へ回すと -1 を値として渡す。true なら、押したときと同じ操作を実行する。
   *     省略すると、ホイールは視点の拡大・縮小に使用する
   * @returns {T} part
   */
  button(part, action, value = null, { label = '', sound = 'audio/click', wheel, ...unknown } = {}) {
    const names = Object.keys(unknown);
    if (names.length) throw new Error(`ObjectView.button: 知らない項目 ${names.join('・')} があります`);
    if (!part?.isObject3D) throw new TypeError('ObjectView.button: 部品は Mesh か Group にしてください');
    if (typeof action !== 'string' || !action) throw new TypeError('ObjectView.button: 操作の名前を指定してください');
    if (wheel !== undefined && wheel !== true && (typeof wheel !== 'string' || !wheel)) throw new TypeError('ObjectView.button: wheel には操作の名前か true を指定してください');
    this.buttons.set(part, { part, action, value, label, sound, wheel });
    return part;
  }
  /**
   * 部品を通り抜けられないようにする。物と一緒に動き、隠した部品は通り抜けられる。この物の操作への見通しは遮らない。
   * 物か部品が動くと、上に立つ参加者も一緒に動く。
   * @template {THREE.Object3D} T
   * @param {T} part この見た目の中のメッシュかグループ
   * @param {{ top?: boolean }} [options] top: 上に乗れるか。既定は true
   * @returns {T} part
   */
  solid(part, { top = true, ...unknown } = {}) {
    const names = Object.keys(unknown);
    if (names.length) throw new Error(`ObjectView.solid: 知らない項目 ${names.join('・')} があります`);
    if (!part?.isObject3D) throw new TypeError('ObjectView.solid: 部品は Mesh か Group にしてください');
    this.solids.set(part, { top });
    return part;
  }
  /**
   * 部品に座れるようにする。座面の高さと向きは形から決まる。物が動くと、座った参加者も一緒に動く。
   * @template {THREE.Object3D} T
   * @param {T} part この見た目の中のメッシュかグループ
   * @param {{ yaw?: number, height?: number, offset?: [number, number], count?: number } | true} [options]
   *   yaw: 座る向き / height: 座面の高さ / offset: 部品の中心からのずれ [x, z]。どれも物の位置と向きを基準にする / count: 並んで座れる人数
   * @returns {T} part
   */
  seat(part, options = true) {
    if (!part?.isObject3D) throw new TypeError('ObjectView.seat: 部品は Mesh か Group にしてください');
    this.seatParts.set(part, FEATURES.seat.parse(options));
    return part;
  }
  /**
   * 人が入る中の範囲を決める。頭がこの中にある間、2人称と3人称のカメラを範囲の中に収める。物が動いても回っても従う。
   * @param {object} options
   * @param {[number, number, number]} options.size 内側の [幅, 高さ, 奥行き]（m）
   * @param {[number, number, number]} [options.at] 範囲の床の中央。物の位置と向きを基準にする
   */
  interior({ size, at = [0, 0, 0], ...unknown } = {}) {
    const names = Object.keys(unknown);
    if (names.length) throw new Error(`ObjectView.interior: 知らない項目 ${names.join('・')} があります`);
    if (!Array.isArray(size) || size.length !== 3 || !size.every((v) => v > 0 && Number.isFinite(v)))
      throw new TypeError('ObjectView.interior: size は [幅, 高さ, 奥行き] を正の数で指定してください');
    if (!Array.isArray(at) || at.length !== 3 || !at.every(Number.isFinite))
      throw new TypeError('ObjectView.interior: at は [x, y, z] の数で指定してください');
    this.interiors.push({ size: [...size], at: [...at] });
  }
  // node を含む部品
  buttonOf(node) {
    for (let at = node; at && at !== this; at = at.parent) if (this.buttons.has(at)) return this.buttons.get(at);
    return null;
  }
  /**
   * この物の位置で音を鳴らす。update は全員の画面で呼ばれるため、参加者には送らない。置く前と、audio プラグインがない場合は鳴らない。
   * @param {string} sound 音の名前か URL。'audio/notes:C4 E4 G4' のように音の高さも指定できる
   * @param {{ range?: number }} [options] range: 聞こえる距離（m。既定20）。構内放送のように、どこでも聞こえる音は Infinity
   */
  playSound(sound, { range = 20, ...unknown } = {}) {
    if (Object.keys(unknown).length || !(range > 2)) throw new Error('ObjectView.playSound: 指定できるのは range（2より大きい距離）だけです');
    this.soundOutput?.(sound, range);
  }
  /**
   * この物の位置で音を鳴らし続ける。同じ名前で呼び直すと、鳴らしたまま音量と高さを変える。volume 0 で止める。
   * 聞く人との距離も呼んだときに計算するため、鳴らす間は毎フレーム呼ぶ（animating() で true を返す）。
   * @param {string} sound 音の名前か URL。'audio/rumble'・'audio/motor:9' は、つなぎ目なく続く
   * @param {{ volume?: number, rate?: number, range?: number }} [options] rate: 再生の速さ。2で1オクターブ高くなる / range: 聞こえる距離（m）
   */
  loopSound(sound, { volume = 1, rate = 1, range = 20, ...unknown } = {}) {
    if (Object.keys(unknown).length || !(volume >= 0 && volume <= 4) || !(rate > 0 && Number.isFinite(rate)) || !(range > 2))
      throw new Error('ObjectView.loopSound: 指定できるのは volume（0〜4）・rate（正の数）・range（2より大きい距離）だけです');
    if (!this.soundOutput || (volume === 0 && !this.loops.has(sound))) return;
    if (volume > 0) this.loops.add(sound); else this.loops.delete(sound);
    this.soundOutput(sound, range, { volume, rate });
  }
  /** 状態か位置が変わったとき、前回の update で読んだほかの物が変わったとき、または animating() が true の間は毎フレーム呼ばれる。animating() を省略すると、部品が変化し続ける間も呼ばれる */
  update() {}
  /**
   * 毎フレーム update が必要な間、true を返す。省略すると、update のたびに部品（位置・向き・大きさ・表示・色・発光）の変化を調べ、変化が続く間は自動で続ける。
   * 部品の多い見た目、部品が動かない間も時間を数える見た目、loopSound を使う見た目、見た目の外の物を動かす場合は書く
   */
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
