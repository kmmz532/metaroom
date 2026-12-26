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
//
// 身体の当たり判定は柔らかい（soft）が既定。押し合ってすり抜けられ、
// 動ける身体（NPC・仲間）は押されて動く。個体で切る・変えるのは
// collider: 'none' | false | 'hard' | { mode, radius, height, softness }。
// 部屋ごとの既定は部屋定義の avatarCollision: 'soft' | 'hard' | 'none' | false
// （個体の指定が勝つ）。自分の身体（プレイヤー）は登録しない。
import * as THREE from 'three';
import { normalizeColliderSpec } from '../physics/collision.js';
import { EntityObject } from '../world/entity/entity-object.js';
import { createCharacter } from './character.js';

const AVATAR_KEYS = new Set([
  'name', 'participantId', 'position', 'yaw', 'actor', 'character', 'object', 'color',
  'control', 'onTick', 'interact', 'collider'
]);

// 部屋定義の avatarCollision を読む関数を作る。registries は host のもの
export function roomAvatarCollision(registries) {
  return (roomId) => {
    try { return registries?.of?.('room')?.get?.(roomId)?.avatarCollision; }
    catch { return undefined; }
  };
}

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
    this._offBodyCollider = null;
    // 個体の指定。無ければ部屋の既定、それも無ければ soft
    this._colliderOption = options.collider;
    if (options.collider !== undefined)
      normalizeColliderSpec(options.collider, 'AvatarEntity collider', { mode: 'soft' });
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

  // 身体の当たり判定の設計。個体の指定 > 部屋の avatarCollision > soft（既定）
  colliderSpecFor(roomCollision) {
    const room = roomCollision === undefined ? undefined
      : normalizeColliderSpec(roomCollision, 'room avatarCollision', { mode: 'soft' });
    const base = { mode: 'soft', radius: 0.3, height: 1.7, softness: 0.5, ...(room ?? {}) };
    return this._colliderOption === undefined ? base
      : normalizeColliderSpec(this._colliderOption, 'AvatarEntity collider', base);
  }
  get colliderSpec() { return this.colliderSpecFor(undefined); }
  setCollider(spec) {
    if (spec !== undefined) normalizeColliderSpec(spec, 'AvatarEntity collider', { mode: 'soft' });
    this._colliderOption = spec;
    return this;
  }

  // 身体の判定の形。位置は actor が正本。動ける身体（参加者でないNPC・仲間）は
  // 押されて動く。遠隔参加者は相手の権威なので押さない（押し戻しの一部だけ受ける）
  bodyCollider(roomCollision, resolveAvatarPush) {
    const spec = () => this.colliderSpecFor(roomCollision);
    const at = () => this.actor.position;
    const pushable = this._participantId === null;
    const collider = {
      entity: this,
      get mode() { return spec().mode; },
      get softness() { return spec().softness ?? 0.5; },
      round: true,
      blocksInteraction: false,
      get minX() { return at().x - spec().radius; },
      get maxX() { return at().x + spec().radius; },
      get minZ() { return at().z - spec().radius; },
      get maxZ() { return at().z + spec().radius; },
      get minY() { return at().y; },
      get height() { return at().y + spec().height; }
    };
    if (pushable) {
      collider.push = (dx, dz) => {
        if (typeof resolveAvatarPush === 'function')
          return resolveAvatarPush(this, dx, dz, collider);
        // Standalone collider use has no room context; the Player supplies the
        // shared collision-aware resolver when the shape enters player:colliders.
        at().x += dx;
        at().z += dz;
      };
    }
    return collider;
  }

  // player:colliders へ身体の判定を登録する。部屋ごとの既定は
  // roomCollision(roomId) が部屋定義の avatarCollision を返す形で渡す。
  // 解除は remove() / dispose() / 戻り値の関数
  registerBodyCollider(hooks, { roomCollision = () => undefined } = {}) {
    if (this._offBodyCollider) return this._offBodyCollider;
    if (!hooks?.filter) throw new Error('AvatarEntity: 身体の当たり判定の登録先（hooks）が必要です');
    const off = hooks.filter('player:colliders', (list, context) => {
      const room = roomCollision(context?.room);
      if (this.colliderSpecFor(room).mode === 'none') return list;
      return [...list, this.bodyCollider(room, context?.resolveAvatarPush)];
    });
    let removed = false;
    this._offBodyCollider = () => {
      if (removed) return false;
      removed = true;
      off();
      if (this._offBodyCollider) this._offBodyCollider = null;
      return true;
    };
    return this._offBodyCollider;
  }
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
    // 身体の柔らかい当たり判定（既定）。部屋の avatarCollision で切れる
    if (env.hooks) this.registerBodyCollider(env.hooks, { roomCollision: env.roomCollision });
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
      this._offBodyCollider?.();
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
    this._offBodyCollider?.();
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
    this._offBodyCollider?.();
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
