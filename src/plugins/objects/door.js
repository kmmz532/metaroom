// 開閉する扉。状態は参加者全員で共有する。閉じている間だけ通れない。
//   const door = new Door({ width: 1.6, locked: (world) => world.object('keypad').state.accepted ? null : '鍵がかかっています' });
//   entities.place('door', door, { position: [0, 0, -3], view: new DoorView(door, { style: 'slide' }), label: '扉' });
// 位置は開口部の床の中央。yaw で向きを変える（正面は +Z）
import * as THREE from 'three';
import { EntityObject } from '../../world/entity/entity-object.js';
import { ObjectView } from '../../world/entity/object-view.js';
import { surfaceMaterial, surfaceMesh } from '../../surfaces.js';

export class Door extends EntityObject {
  static state = { open: false };
  static actions = {
    toggle: { label: (door) => (door.state.open ? 'object.close' : 'object.open') }
  };
  // 閉じた扉の当たり判定。size は世界の x・z 方向のため、向きに合わせる
  static collider = (door) => {
    if (door.state.open) return 'none';
    const [c, s] = [Math.abs(Math.cos(door.yaw)), Math.abs(Math.sin(door.yaw))];
    return { mode: 'hard', size: [door.width * c + door.thickness * s, door.width * s + door.thickness * c], height: door.height, top: false };
  };

  /**
   * @param {object} [options]
   * @param {number} [options.width] 開口部の幅（m）
   * @param {number} [options.height] 開口部の高さ（m）
   * @param {number} [options.thickness] 当たり判定の厚み（m）
   * @param {(world: object) => (string | true | null | false)} [options.locked] 開けられない間は理由の文か true を返す。ほかの物は world.object(id) で読む
   */
  constructor({ width = 1, height = 2.1, thickness = 0.2, locked = null } = {}) {
    super();
    if (![width, height, thickness].every((value) => Number.isFinite(value) && value > 0)) throw new TypeError('Door: width・height・thickness は正の数にしてください');
    if (locked !== null && typeof locked !== 'function') throw new TypeError('Door: locked は、開けられない間に理由を返す関数にしてください');
    Object.assign(this, { width, height, thickness, locked });
  }
  toggle() {
    const reason = !this.state.open && this.locked?.(this.world);
    if (reason) return this.refuse(reason === true ? 'object.locked' : reason);
    this.state.open = !this.state.open;
  }
}

const DEPTH = 0.045; // 扉の板の厚み
const FRAME = 0.06;

// 扉の見た目。枠・板・取っ手を作り、開閉を動かす
//   style  : 'swing'（開き戸）・'slide'（引き戸）・'double'（両開きの引き戸）・'shutter'（上へ開くシャッター）
//   surface: 扉の板の質感 / color: 板の色 / frame: 枠の質感 / frameColor / window: true で上部にガラス窓を付ける
//   wall   : 枠の奥行き。壁の厚みに合わせる（既定 0.2 m）
export class DoorView extends ObjectView {
  constructor(door, { style = 'swing', surface = 'wood', color, frame = 'steel', frameColor = 0x7d8387, window: glazed = false, wall = 0.2, sound = 'audio/door' } = {}) {
    super(door);
    if (!['swing', 'slide', 'double', 'shutter'].includes(style)) throw new Error(`DoorView: style は swing・slide・double・shutter のどれかです（${style}）`);
    Object.assign(this, { style, sound, amount: null, wasOpen: null, leaves: [] });
    const { width, height } = door;
    this.userData.passage = { width, height }; // 前後がふさがれていないか、開口部と合っているかの検査（standing-check.js）
    const steel = surfaceMaterial(frame, { color: frameColor });
    const box = (parent, material, w, h, d, x, y, z) => {
      const mesh = surfaceMesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };
    // 枠は開口部の内側に沿わせ、壁の両面から少し出す
    const reach = wall + 0.03;
    for (const side of [-1, 1]) box(this, steel, FRAME, height - 0.002, reach, side * (width / 2 - FRAME / 2 - 0.001), height / 2 - 0.001, 0);
    box(this, steel, width - FRAME * 2 - 0.004, FRAME, reach - 0.006, 0, height - FRAME / 2 - 0.004, 0);

    const material = surfaceMaterial(surface, color === undefined ? {} : { color });
    const inner = width - FRAME * 2 - 0.012;
    const high = height - FRAME - 0.02;
    const count = style === 'double' ? 2 : 1;
    const w = inner / count - (count - 1) * 0.004;
    for (let i = 0; i < count; i++) {
      const side = count === 1 ? -1 : i ? 1 : -1; // 蝶番か、戸袋のある側
      const leaf = new THREE.Group();
      const centre = count === 1 ? 0 : side * (inner / 4 + 0.002);
      // 開き戸は蝶番を軸にする
      leaf.position.set(style === 'swing' ? centre + side * w / 2 : centre, 0, 0);
      const body = new THREE.Group();
      body.position.set(style === 'swing' ? -side * w / 2 : 0, high / 2 + 0.008, 0);
      // 3人称のカメラとアバターの間に入ったら、部品をまとめて隠す
      body.userData.panel = { width: w, height: high, depth: DEPTH };
      leaf.add(body);
      this.add(leaf);
      this.leaves.push({ leaf, side, w });
      if (style === 'shutter') this.#slats(box, body, material, steel, w, high);
      else this.#panel(box, body, material, steel, w, high, glazed, style, side);
    }
  }

  // 横長の羽根と、下端の手掛け
  #slats(box, body, material, steel, w, h) {
    const count = Math.max(4, Math.round(h / 0.12)), each = h / count;
    for (let i = 0; i < count; i++) box(body, material, w, each - 0.012, DEPTH * 0.6, 0, -h / 2 + each * (i + 0.5), 0);
    box(body, material, w, h, DEPTH * 0.3, 0, 0, 0);
    for (const face of [-1, 1]) box(body, steel, 0.3, 0.03, 0.03, 0, -h / 2 + each * 1.5, face * DEPTH * 0.6);
  }

  // 框（縁の部材）と、奥まった鏡板か窓、取っ手
  #panel(box, body, material, steel, w, h, glazed, style, side) {
    const stile = Math.min(0.12, w * 0.18);
    const rails = [[-h / 2, 0.2], [-h * 0.06, 0.13], [h / 2 - 0.13, 0.13]]; // [下端, 高さ]
    for (const edge of [-1, 1]) box(body, material, stile, h, DEPTH, edge * (w - stile) / 2, 0, 0);
    for (const [bottom, high] of rails) box(body, material, w - stile * 2, high, DEPTH - 0.004, 0, bottom + high / 2, 0);
    for (let i = 0; i < 2; i++) {
      const [from, to] = [rails[i][0] + rails[i][1], rails[i + 1][0]];
      const glass = glazed && i === 1;
      const pane = new THREE.BoxGeometry(w - stile * 2, to - from, glass ? 0.008 : DEPTH - 0.022);
      const mesh = glass
        ? new THREE.Mesh(pane, new THREE.MeshStandardMaterial({ color: 0xbfd0d4, transparent: true, opacity: 0.35, roughness: 0.15 }))
        : surfaceMesh(pane, material);
      mesh.position.y = (from + to) / 2;
      body.add(mesh);
    }
    const x = -side * (w / 2 - stile / 2);
    for (const face of [-1, 1]) {
      const z = face * DEPTH / 2;
      const y = -0.02;
      if (style === 'swing') {
        box(body, steel, 0.045, 0.16, 0.008, x, y, z + face * 0.004);
        box(body, steel, 0.018, 0.018, 0.05, x, y + 0.02, z + face * 0.033);
        box(body, steel, 0.12, 0.02, 0.016, x + side * 0.05, y + 0.02, z + face * 0.064);
      } else {
        for (const end of [-1, 1]) box(body, steel, 0.018, 0.018, 0.04, x, y + end * 0.15, z + face * 0.02);
        box(body, steel, 0.022, 0.36, 0.018, x, y, z + face * 0.047);
      }
    }
  }

  animating() { return this.amount !== null && this.amount !== Number(this.object.state.open); }
  update(dt = 0) {
    const { open } = this.object.state;
    if (this.wasOpen !== null && open !== this.wasOpen && this.sound) this.playSound(this.sound);
    this.wasOpen = open;
    const target = Number(open);
    if (this.amount === null) this.amount = target; // 途中から参加した画面では、動かさずに合わせる
    else {
      this.amount = THREE.MathUtils.damp(this.amount, target, 6, dt);
      if (Math.abs(this.amount - target) < 0.002) this.amount = target;
    }
    for (const { leaf, side, w } of this.leaves) {
      if (this.style === 'swing') leaf.rotation.y = -side * this.amount * 1.65;
      else if (this.style === 'shutter') {
        // 開口部の上端へ巻き取る。壁の外へは出ない
        leaf.scale.y = 1 - this.amount * 0.93;
        leaf.position.y = (this.object.height - FRAME) * (1 - leaf.scale.y);
      }
      else {
        leaf.userData.closed ??= leaf.position.x;
        leaf.position.x = leaf.userData.closed + side * this.amount * (w - 0.05);
      }
    }
  }
}
