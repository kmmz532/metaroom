// トロッコ: ガーデンの線路を往復する2人乗りの小さな乗り物。
// 規則（Trolley）と見た目（TrolleyView）を分けて書く。走行の状態は参加者全員で共有される。
// 座席を2つ登録し、車体と一緒に動かす。
// 座ったアバターが動く座席に追従するのは sitting 側の仕事。
import * as THREE from 'three';
import { surface, surfaceUV } from '../../../extrapack/src/rooms/shared/surfaces.js';
import { createAttachment, EntityObject, ObjectView } from 'metaroom';
import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };

export const lang = { ja_jp, en_us };

const TRACK_Z = -30;
const TRACK_HALF = 6;
const SPEED = 1.2;
const WHEEL_RADIUS = 0.17;
const REACH = 2.2;

// 車輪の側面テクスチャ。無地の円柱だと回っているか分からないので、
// リム・スポーク・ハブを描き、1本だけ色を変えて回転が見えるようにする。
function wheelFaceTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;
  ctx.fillStyle = '#3c4048';
  ctx.beginPath(); ctx.arc(c, c, c, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#23262c';
  ctx.beginPath(); ctx.arc(c, c, c * 0.82, 0, Math.PI * 2); ctx.fill();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ctx.strokeStyle = i === 0 ? '#f4bd68' : '#9aa1ad';
    ctx.lineWidth = size * 0.09;
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.lineTo(c + Math.cos(a) * c * 0.8, c + Math.sin(a) * c * 0.8);
    ctx.stroke();
  }
  ctx.fillStyle = '#c8ced8';
  ctx.beginPath(); ctx.arc(c, c, c * 0.24, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#3c4048';
  ctx.beginPath(); ctx.arc(c, c, c * 0.1, 0, Math.PI * 2); ctx.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export class Trolley extends EntityObject {
  // running: 発車の操作で走っている。axis: 座った人が前後の入力で運転している向き（なければ 0）
  static state = { running: false, direction: 1, axis: 0, driver: null };
  static actions = {
    toggle: { label: (trolley) => (trolley.moving ? 'trolley.stop' : 'trolley.start'), reach: REACH },
    drive: { accepts: (axis) => axis === -1 || axis === 0 || axis === 1, reach: REACH },
    // 座った人が立ったとき。案内には出さない
    leave: { when: () => false, reach: REACH }
  };

  get moving() { return this.state.running || this.state.axis !== 0; }
  toggle() {
    this.state.running = !this.moving;
    this.#steer(null, 0);
  }
  drive(player, axis) {
    // 入力を戻した人が、もう1人の運転を止めない
    if (axis || this.state.driver === player.id) this.#steer(player.id, axis);
  }
  leave(player) {
    this.state.running = false;
    this.drive(player, 0);
  }
  playerLeft(player) { this.drive(player, 0); }
  #steer(driver, axis) {
    this.state.axis = axis;
    this.state.driver = axis ? driver : null;
    if (axis) this.state.direction = axis;
  }

  awake() { return this.moving; }
  tick(dt) {
    const { x, y, z } = this.position;
    const next = x + this.state.direction * SPEED * dt;
    this.position = { x: Math.max(-TRACK_HALF, Math.min(TRACK_HALF, next)), y, z };
    // 端に着いたら折り返す
    if (Math.abs(next) > TRACK_HALF) this.state.direction = next > 0 ? -1 : 1;
  }
}

const woodMaterial = (color, roughness) => surface(new THREE.MeshStandardMaterial({ color, roughness }), 'wood', { gain: 1.2 });
function box(parent, mat, w, h, d, x, y, z) {
  const geo = new THREE.BoxGeometry(w, h, d);
  if (mat.userData.surface) surfaceUV(geo, mat);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

export class TrolleyView extends ObjectView {
  constructor(trolley) {
    super(trolley);
    // 車体: 木の箱、座席板、車輪、取っ手
    const wood = woodMaterial(0xa9744f, 0.8);
    const darkWood = woodMaterial(0x79563b, 0.85);
    box(this, wood, 1.5, 0.1, 1.05, 0, 0.42, 0);
    box(this, wood, 1.5, 0.45, 0.08, 0, 0.68, -0.5);
    box(this, wood, 1.5, 0.45, 0.08, 0, 0.68, 0.5);
    box(this, wood, 0.08, 0.45, 1.05, -0.72, 0.68, 0);
    box(this, wood, 0.08, 0.45, 1.05, 0.72, 0.68, 0);
    box(this, darkWood, 0.55, 0.08, 0.95, -0.35, 0.62, 0);
    box(this, darkWood, 0.08, 0.5, 0.95, -0.62, 0.9, 0);
    const wheelFace = new THREE.MeshStandardMaterial({ map: wheelFaceTexture(), metalness: 0.5, roughness: 0.45 });
    const wheelSide = new THREE.MeshStandardMaterial({ color: 0x3c4048, metalness: 0.7, roughness: 0.4 });
    this.wheels = [[-0.55, -0.35], [0.55, -0.35], [-0.55, 0.35], [0.55, 0.35]].map(([x, z]) => {
      // ジオメトリ側で軸をz方向へ倒しておくと、mesh.rotation.z が
      // そのまま車軸まわりの回転になる。
      const geo = new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.07, 24);
      geo.rotateX(Math.PI / 2);
      const wheel = new THREE.Mesh(geo, [wheelSide, wheelFace, wheelFace]);
      wheel.position.set(x, WHEEL_RADIUS, z);
      this.add(wheel);
      return wheel;
    });
    // 2人分の座席（横並び、前向き）。ワールド座標は車体の現在位置から計算されるので、
    // 座ったアバターが置いていかれない。
    this.seats = [-0.24, 0.24].map((z) => createAttachment({ parent: this,
      local: { x: -0.35, y: 0.66, z }, localYaw: Math.PI / 2 }).bind(
      { room: 'garden', floorY: 0, approachDistance: 1.1 },
      { x: 'x', wz: 'z', seatY: 'y', faceYaw: 'yaw', approachYaw: 'yaw' }));
  }

  update() {
    // 位置から車輪の角度を決める（+xへ進むと車輪は時計回り = rotation.z減少）
    for (const wheel of this.wheels) wheel.rotation.z = -(this.position.x + TRACK_HALF) / WHEEL_RADIUS;
    for (const seat of this.seats) seat.attachment.localYaw = this.object.state.direction * Math.PI / 2;
  }
}

// 線路: レール2本と枕木
function createTrack() {
  const metal = new THREE.MeshStandardMaterial({ color: 0x8a8f98, metalness: 0.7, roughness: 0.35 });
  const darkWood = woodMaterial(0x79563b, 0.85);
  const track = new THREE.Group();
  track.position.set(0, 0, TRACK_Z);
  for (const dz of [-0.35, 0.35]) box(track, metal, TRACK_HALF * 2 + 1, 0.06, 0.08, 0, 0.09, dz);
  // 枕木は同じ形の繰り返しなので InstancedMesh で1ドローコールに。
  // 個別メッシュ24個だと三角形数よりドローコールが重さの正体になる。
  const sleeperXs = [];
  for (let x = -TRACK_HALF - 0.4; x <= TRACK_HALF + 0.4; x += 0.55) sleeperXs.push(x);
  const sleeperGeo = new THREE.BoxGeometry(0.28, 0.05, 1.1);
  if (darkWood.userData.surface) surfaceUV(sleeperGeo, darkWood);
  const sleepers = new THREE.InstancedMesh(sleeperGeo, darkWood, sleeperXs.length);
  const matrix = new THREE.Matrix4();
  sleeperXs.forEach((x, i) => sleepers.setMatrixAt(i, matrix.makeTranslation(x, 0.025, 0)));
  sleepers.instanceMatrix.needsUpdate = true;
  track.add(sleepers);
  return track;
}

export default function trolleyPlugin({ group }) {
  return {
    id: 'trolley',
    setup(context) {
      const track = createTrack();
      group.add(track);
      context.onDispose(() => group.remove(track));

      const trolley = new Trolley();
      const view = new TrolleyView(trolley);
      context.entities.place('trolley', trolley, {
        position: { x: -TRACK_HALF, y: 0, z: TRACK_Z }, view, parent: group, label: 'trolley.name'
      });
      view.seats.forEach((seat, i) => context.register('seat', `trolley-${i}`, { seat }));
      // 車体の当たり判定（動く箱）
      context.hooks.filter('player:colliders', colliders => [...colliders, {
        minX: view.position.x - 0.8, maxX: view.position.x + 0.8,
        minZ: TRACK_Z - 0.55, maxZ: TRACK_Z + 0.55, height: 0.95
      }]);

      // 運転は共通の移動入力（input:move の forward 軸）だけを読む。
      // W/S・スマホのスティック・ゲームパッド・VRはCore側で同じ軸に合成済みで、
      // 乗り物側がデバイスごとに読み分けない。
      let seated = false;
      let axis = 0;
      const drive = (next) => {
        if (next === axis) return;
        axis = next;
        context.entities.perform(trolley, 'drive', axis);
      };
      const stand = () => {
        if (!seated) return;
        seated = false;
        axis = 0;
        context.entities.perform(trolley, 'leave');
      };
      context.hooks.on('player:seated', seat => {
        if (view.seats.includes(seat)) seated = true;
        else stand();
      });
      context.hooks.on('player:stood', stand);
      context.hooks.on('input:cancel', () => drive(0));
      // 座っている間は移動入力を乗っ取る（前進で立ってしまわないように）。
      // 前後軸をそのままトロッコの前後として読み、歩行へは渡さない。
      context.hooks.filter('input:move', move => {
        if (!seated) return move;
        drive(move.forward > 0.35 ? 1 : move.forward < -0.35 ? -1 : 0);
        return { ...move, forward: 0, right: 0 };
      });
      return { isRunning: () => trolley.moving, position: () => trolley.position.x };
    }
  };
}
