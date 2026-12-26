// 共通の追従（attachment）仕組み。
//
// 座席専用ではない。乗り物の座席、運ばれる物、親に付いて動く表示、
// 操作対象の位置など、「動く親に対する相対位置」を持つものは全部これで表す。
// プラグインごとに座標を書き換え続けるのではなく、親と相対位置
// （local / localYaw）を一度宣言すれば、ワールド位置・向きは親の
// 現在の姿勢から毎回計算される。親が動いても古い座標が残らない。
//
// 親（anchor / parent）に使える形:
// - THREE.Object3D（入れ子の親・回転・拡縮も含めて計算する）
// - { position: {x, y, z}, yaw } のような姿勢を持つ素のオブジェクト
//   （yaw の代わりに heading / rotation.y でもよい。{x, y, z, yaw} でもよい）
// - 姿勢を返す関数 () => ({ x, y, z, yaw })
//
// 使い方:
//   const a = createAttachment({ parent: cart, local: { x: -0.35, y: 0.66, z: 0 }, localYaw: Math.PI / 2 });
//   a.pose();            // { x, y, z, wz, yaw, faceYaw } 現在のワールド姿勢
//   a.applyTo(mesh);     // Object3D / {x,y,z} / 関数へ現在の姿勢を反映
//   a.bind(record, { x: 'x', wz: 'z', seatY: 'y', faceYaw: 'yaw' });
//                        // 素のレコードのフィールドを生きた値にする（座席など）
//
//   const handle = attach(child, { parent: cart, local, localYaw, hooks });
//   handle.detach();     // frame フックでの自動追従を止める（最後の姿勢のまま）

const ATTACHMENT_KEYS = new Set(['anchor', 'parent', 'local', 'localYaw']);
const ATTACH_KEYS = new Set([...ATTACHMENT_KEYS, 'hooks', 'followYaw', 'fields']);
const POSE_KEYS = new Set(['x', 'y', 'z', 'wz', 'yaw', 'faceYaw']);

function checkKeys(options, allowed, what) {
  for (const key of Object.keys(options))
    if (!allowed.has(key)) throw new Error(`${what}: unknown option "${key}"`);
}

function normalizeLocal(local) {
  if (local === undefined) return { x: 0, y: 0, z: 0 };
  const value = Array.isArray(local)
    ? { x: local[0], y: local[1], z: local[2] }
    : local;
  if (!value || typeof value !== 'object' ||
      ![value.x ?? 0, value.y ?? 0, value.z ?? 0].every(Number.isFinite))
    throw new Error('attachment: local must be {x, y, z} or [x, y, z] with finite values');
  return { x: value.x ?? 0, y: value.y ?? 0, z: value.z ?? 0 };
}

function isObject3D(value) {
  return value && typeof value.localToWorld === 'function' &&
    typeof value.updateWorldMatrix === 'function' &&
    typeof value.getWorldQuaternion === 'function' &&
    value.position && typeof value.position.clone === 'function' &&
    value.quaternion && typeof value.quaternion.clone === 'function';
}

// 素の姿勢 {x, y, z, yaw} を取り出す。Object3D 以外の親用。
function plainPose(parent) {
  const value = typeof parent === 'function' ? parent() : parent;
  if (!value || typeof value !== 'object')
    throw new Error('attachment: parent must be an Object3D, a pose object, or a function returning a pose');
  const p = value.position ?? value;
  const yaw = value.yaw ?? value.heading ?? value.faceYaw ?? value.rotation?.y ?? 0;
  const pose = { x: p.x, y: p.y ?? 0, z: p.z ?? p.wz, yaw };
  if (![pose.x, pose.y, pose.z, pose.yaw].every(Number.isFinite))
    throw new Error('attachment: parent pose needs finite x, y, z and yaw');
  return pose;
}

export function createAttachment(options = {}) {
  if (!options || typeof options !== 'object')
    throw new Error('attachment: options object is required');
  checkKeys(options, ATTACHMENT_KEYS, 'attachment');
  const parent = options.parent ?? options.anchor;
  if (!parent) throw new Error('attachment: parent (or anchor) is required');
  const local = normalizeLocal(options.local);
  let localYaw = options.localYaw ?? 0;
  if (!Number.isFinite(localYaw))
    throw new Error(`attachment: localYaw must be finite, got ${options.localYaw}`);
  // 親の形は生成時に確かめる。黙って動かない形を作らない。
  if (!isObject3D(parent)) plainPose(parent);

  const attachment = {
    parent,
    anchor: parent,
    local,
    get localYaw() { return localYaw; },
    set localYaw(value) {
      if (!Number.isFinite(value))
        throw new Error(`attachment: localYaw must be finite, got ${value}`);
      localYaw = value;
    },
    // 現在のワールド姿勢。wz / faceYaw は座席など既存の読み方への別名。
    pose() {
      let x, y, z, yaw;
      if (isObject3D(parent)) {
        parent.updateWorldMatrix(true, false);
        const world = parent.localToWorld(parent.position.clone().set(local.x, local.y, local.z));
        const q = parent.getWorldQuaternion(parent.quaternion.clone());
        // 前方 (0,0,1) をクォータニオンで回した向きから yaw を取る。
        const fx = 2 * (q.x * q.z + q.w * q.y);
        const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
        ({ x, y, z } = world);
        yaw = Math.atan2(fx, fz) + localYaw;
      } else {
        const p = plainPose(parent);
        const cos = Math.cos(p.yaw);
        const sin = Math.sin(p.yaw);
        x = p.x + cos * local.x + sin * local.z;
        y = p.y + local.y;
        z = p.z - sin * local.x + cos * local.z;
        yaw = p.yaw + localYaw;
      }
      return { x, y, z, wz: z, yaw, faceYaw: yaw };
    },
    position(target) {
      const pose = attachment.pose();
      if (target?.set) return target.set(pose.x, pose.y, pose.z);
      return { x: pose.x, y: pose.y, z: pose.z };
    },
    yaw() { return attachment.pose().yaw; },
    // 対象へ現在の姿勢を反映する。対象は Object3D、{position, rotation}、
    // {x, y, z, yaw?} の素のオブジェクト、姿勢を受け取る関数のどれでもよい。
    applyTo(target, { followYaw = true } = {}) {
      const pose = attachment.pose();
      if (typeof target === 'function') { target(pose); return pose; }
      if (!target || typeof target !== 'object')
        throw new Error('attachment: applyTo target must be an object or a function');
      if (target.position && typeof target.position === 'object') {
        if (target.position.set) target.position.set(pose.x, pose.y, pose.z);
        else Object.assign(target.position, { x: pose.x, y: pose.y, z: pose.z });
      } else {
        target.x = pose.x;
        target.y = pose.y;
        target.z = pose.z;
        if ('wz' in target) target.wz = pose.z;
      }
      if (followYaw) {
        if (target.rotation && typeof target.rotation === 'object') target.rotation.y = pose.yaw;
        for (const key of ['yaw', 'heading', 'faceYaw'])
          if (key in target) target[key] = pose.yaw;
      }
      return pose;
    },
    // 素のレコードのフィールドを、親の現在姿勢から計算される生きた値にする。
    // fields は { レコードのキー: 'x'|'y'|'z'|'wz'|'yaw'|'faceYaw' } か
    // { キー: { from: 'yaw', offset: 数値 } } か { キー: (pose) => 値 }。
    bind(record, fields) {
      if (!record || typeof record !== 'object')
        throw new Error('attachment: bind record must be an object');
      if (!fields || typeof fields !== 'object' || !Object.keys(fields).length)
        throw new Error('attachment: bind fields must be a non-empty object');
      const descriptors = {};
      for (const [key, spec] of Object.entries(fields)) {
        let read;
        if (typeof spec === 'function') read = () => spec(attachment.pose());
        else if (typeof spec === 'string' && POSE_KEYS.has(spec))
          read = () => attachment.pose()[spec];
        else if (spec && typeof spec === 'object' && POSE_KEYS.has(spec.from) &&
            Number.isFinite(spec.offset ?? 0))
          read = () => attachment.pose()[spec.from] + (spec.offset ?? 0);
        else
          throw new Error(`attachment: bind field "${key}" must name a pose key (x/y/z/wz/yaw/faceYaw), {from, offset}, or a function`);
        descriptors[key] = { enumerable: true, configurable: true, get: read };
      }
      Object.defineProperties(record, descriptors);
      record.attachment = attachment;
      return record;
    }
  };
  return attachment;
}

// 対象を親に取り付けて追従させる。hooks を渡すと frame ごとに自動で
// 反映され、detach() で止まる。hooks が無ければ update() を自分で呼ぶ。
export function attach(target, options = {}) {
  if (!options || typeof options !== 'object')
    throw new Error('attach: options object is required');
  checkKeys(options, ATTACH_KEYS, 'attach');
  const { hooks = null, followYaw = true, fields = null } = options;
  if (hooks !== null && typeof hooks?.on !== 'function')
    throw new Error('attach: hooks must provide on(name, fn)');
  const attachment = createAttachment({
    parent: options.parent, anchor: options.anchor,
    local: options.local, localYaw: options.localYaw
  });
  if (fields) attachment.bind(target, fields);
  let detached = false;
  const update = () => {
    if (detached) return attachment.pose();
    return attachment.applyTo(target, { followYaw });
  };
  update();
  // 親が動く間は親の側が描画を続けるため、追従だけのために描き続けない
  const off = hooks ? hooks.on('frame', update, { active: () => false }) : null;
  return {
    attachment,
    target,
    pose: () => attachment.pose(),
    update,
    get detached() { return detached; },
    detach() {
      if (detached) return false;
      detached = true;
      off?.();
      return true;
    }
  };
}
