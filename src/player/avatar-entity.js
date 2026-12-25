// 身体（AvatarEntity）。階層は確定: WorldObject > EntityObject > AvatarEntity。
//
// プレイヤー・NPC・遠隔参加者は別クラスにしない。身体は同じ AvatarEntity で、
// 違いは制御入力だけ（ローカル入力／AI／ネットワーク受信）。
// 参加者（Participant）は接続の識別で身体とは別。プレイヤーは「参加者が
// 操作する AvatarEntity」、NPCは「参加者のいない AvatarEntity」、遠隔は
// 「相手の参加者を映す AvatarEntity」。
//
// 階層と同期経路は別。AvatarEntity が EntityObject の子でも、プレイヤーと
// 遠隔は共有Entity（EntityWorld）には登録しない。姿勢は参加者と同じ経路で
// 共有し、共有Entityとして二重に権威化しない。
//
//   const npc = new AvatarEntity({ name: '案内人', position: [2, 0, -3] });
//   app.objects.add(npc);   // NPCが部屋に立つ
//   npc.say('ようこそ');
//   app.objects.remove(npc);
import * as THREE from 'three';
import { EntityObject } from '../world/entity/entity-object.js';
import { createCharacter } from './character.js';

const AVATAR_KEYS = new Set([
  'name', 'participantId', 'position', 'yaw', 'actor', 'character', 'object', 'color',
  'control', 'onTick', 'interact'
]);

function positionOf(position) {
  if (position === undefined) return [0, 0, -3];
  const values = Array.isArray(position) ? position : [position?.x, position?.y, position?.z];
  const fallback = [0, 0, -3];
  return values.map((value, i) => {
    if (value === undefined) return fallback[i];
    if (!Number.isFinite(value)) throw new Error('AvatarEntity: position は [x, y, z] の数で指定してください');
    return value;
  });
}

// モデルが渡されないNPCの仮の身体。アバターモデルを載せる場合は
// object（THREE.Group）か character を渡す。
function placeholderBody(color = 0x4f8ff7) {
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.85, 6, 16), material);
  body.position.y = 0.85;
  body.castShadow = true;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 24, 18), material);
  head.position.y = 1.62;
  head.castShadow = true;
  group.add(body, head);
  group.userData.placeholder = true;
  return group;
}

export class AvatarEntity extends EntityObject {
  constructor(options = {}) {
    super();
    if (!options || typeof options !== 'object' || Array.isArray(options))
      throw new Error('AvatarEntity: オプションはオブジェクトで指定してください');
    const unknown = Object.keys(options).filter((key) => !AVATAR_KEYS.has(key));
    if (unknown.length)
      throw new Error(`AvatarEntity: 知らないオプション ${unknown.join('・')}（使えるのは ${[...AVATAR_KEYS].join('・')}）`);
    const { name = 'NPC', yaw = 0, control = null, onTick = null } = options;
    if (!Number.isFinite(yaw)) throw new Error('AvatarEntity: yaw は数で指定してください');
    if (control !== null && typeof control !== 'function' && typeof control?.update !== 'function')
      throw new Error('AvatarEntity: control は関数か update(dt, avatar) を持つ物で指定してください');
    if (onTick !== null && typeof onTick !== 'function')
      throw new Error('AvatarEntity: onTick は関数で指定してください');

    if (options.participantId !== undefined && options.participantId !== null && typeof options.participantId !== 'string')
      throw new Error('AvatarEntity: participantId は文字列で指定してください');
    this._name = String(name);
    // 参加者（接続）の識別。NPCは null、遠隔は相手の参加者ID。身体とは別
    this._participantId = options.participantId ?? null;
    this._control = control;
    this._onTick = onTick;
    this._env = null;
    this._interactHandle = null;
    this._interactSpec = options.interact ?? null;
    this._sayText = '';
    this._saySprite = null;

    // 身体。character が渡されればそれを使い、無ければ作る。
    // object が渡されれば見た目として actor の下に入れる。
    this.character = options.character ?? createCharacter({
      actor: options.actor ?? new THREE.Group()
    });
    this.actor = this.character.actor;
    if (options.object) this.actor.add(options.object);
    else if (!options.character && !options.actor) this.actor.add(placeholderBody(options.color));
    this.actor.position.set(...positionOf(options.position));
    this.actor.rotation.y = yaw;
    this.bind(this.actor);
  }

  get name() { return this._name; }
  get participantId() { return this._participantId; }
  set name(value) { this._name = String(value); }
  // 身体の姿勢が正本。共有Entityの position（共有データ）とは別経路
  get position() { return this.actor.position; }
  set position(value) { this.actor.position.set(...positionOf(value)); }
  get yaw() { return this.actor.rotation.y; }
  set yaw(value) {
    if (!Number.isFinite(value)) throw new Error('AvatarEntity: yaw は数で指定してください');
    this.actor.rotation.y = value;
  }
  get added() { return this._env !== null; }
  get object() { return this.actor; }
  get said() { return this._sayText; }

  // 制御入力の差し替え。ローカル入力／AI／ネットワーク受信のどれでもよい
  setControl(control) {
    if (control !== null && typeof control !== 'function' && typeof control?.update !== 'function')
      throw new Error('AvatarEntity: control は関数か update(dt, avatar) を持つ物で指定してください');
    this._control = control;
    return this;
  }

  // 1刻み進める。制御が移動を決め、身体（character）が姿勢を進める
  update(dt) {
    const move = typeof this._control === 'function'
      ? this._control(dt, this)
      : this._control?.update(dt, this);
    const moving = this.character.step(dt, move ?? null);
    this.character.animate(dt, moving);
    this._onTick?.(dt, this);
    return moving;
  }

  // ネットワーク受信の制御入力。届いた状態を受け取り、follow で追う。
  // 遠隔参加者と、ホストが動かす人物（ai-companion の非ホスト側）が使う
  receive(state, at) { return this.character.receive(state, at); }
  follow(dt, realtime = false) { return this.character.follow(dt, realtime); }
  received() { return this.character.received(); }
  // 身体の出力。入力の種類によらず同じ形
  pose() { return this.character.pose(); }
  action() { return this.character.action(); }
  actionAge() { return this.character.actionAge(); }
  act(id, params) { return this.character.act(id, params); }
  reset() { return this.character.reset(); }
  place(ref) { return this.character.place(ref); }
  render(ref, dt, action) { return this.character.render(ref, dt, action); }

  say(text) {
    this._sayText = String(text ?? '');
    if (typeof document === 'undefined') return this;
    if (!this._sayText) {
      if (this._saySprite) this._saySprite.visible = false;
      return this;
    }
    if (!this._saySprite) {
      const canvas = document.createElement('canvas');
      canvas.width = 512; canvas.height = 128;
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
      sprite.scale.set(1.6, 0.4, 1);
      sprite.position.y = 2.05;
      sprite.userData.canvas = canvas;
      sprite.userData.texture = texture;
      this.actor.add(sprite);
      this._saySprite = sprite;
    }
    const { canvas, texture } = this._saySprite.userData;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.beginPath();
    ctx.roundRect(8, 8, canvas.width - 16, canvas.height - 16, 28);
    ctx.fill();
    ctx.fillStyle = '#1f2937';
    ctx.font = 'bold 44px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(this._sayText, canvas.width / 2, canvas.height / 2, canvas.width - 48);
    texture.needsUpdate = true;
    this._saySprite.visible = true;
    return this;
  }

  // app.objects.add() / context.objects.add() から呼ばれる
  _attach(env) {
    if (this.disposed)
      throw new Error('AvatarEntity: dispose() 済みの身体は追加できません。新しく作ってください');
    if (this._env === env) return false;
    if (this._env)
      throw new Error('AvatarEntity: すでに別の部屋に追加されています。先に remove() してください');
    if (!env.scene?.add) throw new Error('AvatarEntity: 追加先の scene がありません');
    env.scene.add(this.actor);
    try {
      if (this._interactSpec) {
        if (!env.registries?.register)
          throw new Error('AvatarEntity: 操作の登録先がありません（createMetaroom 経由で使ってください）');
        const specs = (Array.isArray(this._interactSpec) ? this._interactSpec : [this._interactSpec])
          .map((spec, i) => {
            const value = typeof spec === 'function' ? { run: spec } : spec;
            if (typeof value?.run !== 'function')
              throw new Error('AvatarEntity: interact.run（操作したときに呼ぶ関数）が必要です');
            return { verb: String(value.verb ?? '話す'), name: value.name, reach: value.reach, approach: value.approach, available: value.available, run: value.run, key: i };
          });
        this._interactHandle = env.registerInteractable(this, this.actor, specs);
      }
    } catch (error) {
      this.actor.removeFromParent();
      throw error;
    }
    this._env = env;
    this.activate();
    env.invalidate();
    return true;
  }

  // プレイヤーの身体のように、すでに部屋に入っている場合の印
  _markAdded() {
    if (this.phase === 'placing') this.activate();
    this._env = this._env ?? 'placed';
    return this;
  }

  remove() {
    if (!this._env || this._env === 'placed') return false;
    const env = this._env;
    this._interactHandle?.remove();
    this._interactHandle = null;
    this.actor.removeFromParent();
    this._env = null;
    this.deactivate();
    env.invalidate();
    return true;
  }

  dispose() {
    if (this.disposed) return false;
    this.remove();
    this.actor.traverse((node) => {
      node.geometry?.dispose?.();
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const material of materials) {
        material?.map?.dispose?.();
        material?.dispose?.();
      }
    });
    this.actor.removeFromParent();
    return super.dispose();
  }
}
