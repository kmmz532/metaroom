// 手に持つ物。物の形だけを渡すと、手のひらと口の位置をアバターごとに調べ、
// 持つ・拾う・戻す・口へ運ぶ動作（エモートの定義）を作る
//
//   const item = createHandItem({ create: () => ({ root: 物 }) });
//   context.register('avatar-action', id, () => item.eat());
//   player.playEmote(id, item.eat(player));
//   hold(player)、pickUp(player, 位置)、putBack(player, 位置)、eat(player) が動作を返す。setVisible(player, false) で隠す
//
//   radius: 握る部分の半径（m）。省略すると物の外形から求める。手の大きさに合わせて拡大・縮小する
//   create: 手ごとに1つ作る。root の原点を中心とし、+Y は親指の側、+Z は手のひらと反対（食べるときの口の側）を向く
//   eating: (held, time) => void。食べる間の見た目の変化。held は create の戻り値
import * as THREE from 'three';
import { reachHand, twistToPalm } from './pose.js';

const DEFAULT_HELD_RADIUS = 0.05;
const isFiniteVector3 = value => value && Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.z);
const isFiniteQuaternion = value => value && Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.z) && Number.isFinite(value.w) && Number.isFinite(value.lengthSq()) && value.lengthSq() > 1e-8;
function hasFiniteTransformChain(object) {
  if (!object?.isObject3D) return false;
  for (let node = object; node; node = node.parent) {
    if (!isFiniteVector3(node.position) || !isFiniteQuaternion(node.quaternion) || !isFiniteVector3(node.scale)) return false;
    if (node.matrixAutoUpdate === false && !node.matrix.elements.every(Number.isFinite)) return false;
  }
  return true;
}

// Resolve face and hand landmarks from each avatar's own rig instead of assuming one model scale.
const OPEN_MOUTH = /^(a|aa|mouth_?a|mouth_?open|jaw_?open|viseme_?aa?|vrc\.v_aa|fcl_mth_a)$/i;
const faces = new WeakMap(); // head bone → { mouth, forward } in the bone's space

// The lips are where the "a" shape moves the face the most. Null when the model has no such shape.
function findMouth(actor, head, forward) {
  const point = new THREE.Vector3();
  let best = null;
  actor.traverse(mesh => {
    if (!mesh.isMesh || !mesh.visible || !mesh.getVertexPosition) return;
    const name = Object.keys(mesh.morphTargetDictionary ?? {}).find(key => OPEN_MOUTH.test(key));
    const morph = name && mesh.geometry.morphAttributes?.position?.[mesh.morphTargetDictionary[name]];
    if (!morph || !mesh.geometry.morphTargetsRelative) return;
    const moved = [];
    let peak = 0;
    for (let i = 0; i < morph.count; i++) {
      const amount = point.fromBufferAttribute(morph, i).length();
      moved.push(amount);
      peak = Math.max(peak, amount);
    }
    if (!(peak > (best?.peak ?? 1e-5))) return;
    const mouth = new THREE.Vector3();
    let total = 0;
    let front = -Infinity;
    moved.forEach((amount, i) => {
      if (amount < peak * 0.4) return;
      mesh.getVertexPosition(i, point);
      head.worldToLocal(point.applyMatrix4(mesh.matrixWorld));
      mouth.addScaledVector(point, amount);
      total += amount;
      front = Math.max(front, point.dot(forward));
    });
    mouth.divideScalar(total);
    mouth.addScaledVector(forward, front - mouth.dot(forward));
    if (isFiniteVector3(mouth)) best = { peak, mouth };
  });
  return best?.mouth ?? null;
}

// Where the lips are and which way the face points (world space), or null.
export function resolveFace(rig, actor, height = 1.6) {
  const head = rig?.head?.bone ?? rig?.head;
  if (!head?.isObject3D || !actor?.isObject3D || !hasFiniteTransformChain(actor) || !hasFiniteTransformChain(head)) return null;
  actor.updateWorldMatrix(true, true);
  let face = faces.get(head);
  if (!face) {
    // A head bone's axes differ by model (VRM 0 faces its own -Z), so take the front from the avatar's.
    const toHead = head.parent.getWorldQuaternion(new THREE.Quaternion())
      .multiply(rig.head.baseQuat ?? head.quaternion).invert();
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(actor.getWorldQuaternion(new THREE.Quaternion()))
      .applyQuaternion(toHead).normalize();
    let mouth = findMouth(actor, head, forward);
    if (!mouth) {
      // Head-to-neck distance is model-specific; use avatar height only when the rig has no neck.
      const neck = rig?.neck?.bone ?? rig?.neck;
      const headPosition = head.getWorldPosition(new THREE.Vector3());
      const neckLength = neck?.isObject3D && hasFiniteTransformChain(neck) ? headPosition.distanceTo(neck.getWorldPosition(new THREE.Vector3())) : 0;
      const headUnit = THREE.MathUtils.clamp(neckLength || height * 0.12, height * 0.065, height * 0.19);
      mouth = new THREE.Vector3(0, -headUnit * 0.34, 0).applyQuaternion(toHead).addScaledVector(forward, headUnit * 0.62 + height * 0.035);
    }
    if (!isFiniteVector3(mouth) || !isFiniteVector3(forward)) return null;
    face = { mouth, forward };
    faces.set(head, face);
  }
  const mouth = head.localToWorld(face.mouth.clone());
  const forward = face.forward.clone().transformDirection(head.matrixWorld);
  return isFiniteVector3(mouth) && isFiniteVector3(forward) ? { mouth, forward } : null;
}

// Where a held object rests: direction and distance from the wrist, palm normal and fitting radius (world space), or null.
export function resolvePalm(rig) {
  const wrist = rig?.rightHand?.bone ?? rig?.rightHand;
  if (!wrist?.isObject3D || !hasFiniteTransformChain(wrist)) return null;
  wrist.updateWorldMatrix(true, false);
  const wristPosition = wrist.getWorldPosition(new THREE.Vector3());
  if (!isFiniteVector3(wristPosition)) return null;

  // Aim from the wrist toward the bases of the fingers, not along the forearm.
  // The forearm axis points back into the arm and made the object look detached from the grip.
  const fingerBases = (rig?.rightFingers ?? [])
    .filter(finger => finger?.segment === 0 && finger.finger !== 'thumb' && finger.bone?.isObject3D && hasFiniteTransformChain(finger.bone))
    .map(finger => finger.bone.getWorldPosition(new THREE.Vector3()))
    .filter(isFiniteVector3);
  const direction = new THREE.Vector3();
  let offset = 0.04;
  let radius = DEFAULT_HELD_RADIUS;
  if (fingerBases.length) {
    for (const position of fingerBases) direction.add(position);
    direction.multiplyScalar(1 / fingerBases.length).sub(wristPosition);
    const length = direction.length();
    offset = THREE.MathUtils.clamp(length, 0.025, 0.09);
    radius = THREE.MathUtils.clamp(length * 0.85, 0.042, 0.055);
  } else {
    const rotation = wrist.getWorldQuaternion(new THREE.Quaternion());
    if (!isFiniteQuaternion(rotation)) return null;
    direction.set(0, 0, 1).applyQuaternion(rotation);
    const elbow = rig?.rightLowerArm?.bone ?? rig?.rightLowerArm;
    if (elbow?.isObject3D && hasFiniteTransformChain(elbow)) {
      const elbowPosition = elbow.getWorldPosition(new THREE.Vector3());
      const forearmLength = elbowPosition.distanceTo(wristPosition);
      if (Number.isFinite(forearmLength)) offset = THREE.MathUtils.clamp(forearmLength * 0.12, 0.018, 0.055);
    }
  }
  if (!isFiniteVector3(direction) || direction.lengthSq() < 1e-8 || !Number.isFinite(offset)) return null;
  direction.normalize();
  let palm = null;
  if (rig.rightPalm?.isVector3) {
    palm = rig.rightPalm.clone().transformDirection(wrist.matrixWorld);
    palm.addScaledVector(direction, -palm.dot(direction)).normalize();
    if (!isFiniteVector3(palm) || palm.lengthSq() < 0.5) palm = null;
  }
  return { direction, offset, palm, radius };
}

function setChewPose(actor, openAmount, player, baselines) {
  const openPattern = /(jaw.?open|mouth.?open|viseme.?a|viseme.?aa|mouth.?a|fcl.?mth.?a|^aa?$)/i;
  const roundPattern = /(viseme.?o|viseme.?u|mouth.?o|fcl.?mth.?o)/i;
  const closePattern = /(mouth.?close|jaw.?close|fcl.?mth.?close)/i;
  if (actor?.traverse) actor.traverse(node => {
    if (!node.isMesh || !node.morphTargetDictionary || !node.morphTargetInfluences) return;
    for (const [name, index] of Object.entries(node.morphTargetDictionary)) {
      const kind = openPattern.test(name) ? 'open' : roundPattern.test(name) ? 'round' : closePattern.test(name) ? 'close' : null;
      if (!kind) continue;
      if (!baselines.has(node)) baselines.set(node, new Map());
      const values = baselines.get(node);
      if (!values.has(index)) values.set(index, node.morphTargetInfluences[index] || 0);
      const base = values.get(index);
      const amount = kind === 'open' ? openAmount : kind === 'round' ? openAmount * 0.16 : (1 - openAmount) * 0.12;
      node.morphTargetInfluences[index] = Math.max(0, base * (1 - Math.min(1, openAmount)) + amount);
    }
  });
  const manager = player?.avatar?.vrm?.expressionManager;
  if (manager?.setValue) {
    if (!baselines.has(manager)) baselines.set(manager, new Map());
    const values = baselines.get(manager);
    for (const [name, factor] of [['aa', 1], ['oh', 0.18], ['blink', 0]]) {
      if (name === 'blink') continue;
      const expression = manager.getExpression?.(name);
      if (!expression) continue;
      if (!values.has(name)) values.set(name, Number(expression.weight) || 0);
      const base = values.get(name);
      manager.setValue(name, Math.max(0, base * (1 - openAmount) + openAmount * factor));
    }
  }
}

// In front of the chest on the right side, the object resting on the upturned palm.
const HOLD_PALM = [0.55, 0.8, -0.15];
const holdCenter = ({ shoulder, forward, outward, height }) => shoulder.clone()
  .addScaledVector(forward, height * 0.135).addScaledVector(outward, height * 0.012).add(new THREE.Vector3(0, -height * 0.075, 0));
const elbowBend = ({ axis }) => axis(-0.45, -1, -0.25);

// Pick up, hold, eat and return follow one another without lowering the arm, so each action
// starts and ends at the holding pose and fades by its own weight instead of the emote blend.
const CONTINUOUS = 0.001;
const smooth = (value, from, to) => THREE.MathUtils.smoothstep(value, from, to);

const limbPose = new WeakMap();

export function createHandItem({ create, radius: modelRadius, eating = null }) {
  if (modelRadius !== undefined && !(modelRadius > 0)) throw new Error('createHandItem: radius は正の数で指定してください');
  // Action definitions are resolved every frame, so keep the held object by hand bone.
  const instances = new WeakMap();
  function heldBy(hand) {
    let held = instances.get(hand);
    if (held) return held;
    held = Object.assign(create(), { holding: false });
    if (modelRadius === undefined) {
      const size = new THREE.Box3().setFromObject(held.root).getSize(new THREE.Vector3());
      modelRadius = Math.max(size.x, size.y, size.z) / 2;
      if (!(modelRadius > 0)) throw new Error('createHandItem: create が返す root に形がありません');
    }
    held.root.scale.setScalar(DEFAULT_HELD_RADIUS / modelRadius);
    held.root.visible = false;
    hand.add(held.root);
    instances.set(hand, held);
    return held;
  }

  // Rest the object on the palm: past the wrist toward the finger bases, and out of the palm by its radius.
  function placeInHand(hand, rig) {
    const landmark = resolvePalm(rig);
    if (!landmark || !hasFiniteTransformChain(hand)) return null;
    hand.updateWorldMatrix(true, false);
    const toHand = hand.matrixWorld.clone().invert();
    const held = heldBy(hand);
    const { root } = held;
    const center = hand.getWorldPosition(new THREE.Vector3()).addScaledVector(landmark.direction, landmark.offset);
    const radius = landmark.radius;
    if (landmark.palm) {
      center.addScaledVector(landmark.palm, radius * 1.1);
      // Top toward the thumb, front away from the palm.
      const z = landmark.palm.clone().transformDirection(toHand);
      const y = landmark.direction.clone().cross(landmark.palm).transformDirection(toHand);
      if (y.lengthSq() > 1e-8) root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z).normalize(), y, z));
    }
    center.applyMatrix4(toHand);
    if (!isFiniteVector3(center)) return null;
    root.position.copy(center);
    root.scale.setScalar(radius / modelRadius / hand.getWorldScale(new THREE.Vector3()).x);
    return held;
  }

  // The wrist position that puts the held object's center at `center` with the palm facing `palm`
  // (actor space). The offset from wrist to object turns with the forearm, so solve the arm a few times
  // and restore it; the avatar pose then applies the same targets.
  function wristFor({ rig, actor, hand, center, palm, bend }) {
    const upper = rig.rightUpperArm.bone;
    const lower = rig.rightLowerArm?.bone;
    const target = center.clone();
    if (!lower) return target;
    const saved = limbPose.get(hand) ?? { upper: new THREE.Quaternion(), lower: new THREE.Quaternion() };
    limbPose.set(hand, saved);
    saved.upper.copy(upper.quaternion);
    saved.lower.copy(lower.quaternion);
    const { root } = heldBy(hand);
    const wrist = new THREE.Vector3();
    const offset = new THREE.Vector3();
    for (let i = 0; i < 4; i++) {
      if (!reachHand(upper, lower, hand, target, 1, bend)) break;
      twistToPalm(lower, hand, rig.rightPalm, palm, 1, actor);
      hand.updateWorldMatrix(true, false);
      root.updateWorldMatrix(false, false);
      offset.setFromMatrixPosition(root.matrixWorld).sub(wrist.setFromMatrixPosition(hand.matrixWorld));
      target.copy(center).sub(offset);
    }
    upper.quaternion.copy(saved.upper);
    lower.quaternion.copy(saved.lower);
    upper.updateWorldMatrix(false, true);
    return target;
  }

  // Rig landmarks shared by every action, or null when the avatar cannot be posed.
  function resolvePose(player, context) {
    const rig = context?.rig ?? (player?.avatar?.bones || player?.avatar?.defaultParts);
    const actor = context?.actor ?? player?.group;
    const hand = rig?.rightHand?.bone ?? rig?.rightHand;
    const held = hand?.isObject3D ? placeInHand(hand, rig) ?? heldBy(hand) : null;
    const upper = rig?.rightUpperArm?.bone;
    if (!held || !upper || !actor || !hasFiniteTransformChain(actor) || !hasFiniteTransformChain(upper)) return { held };
    actor.updateWorldMatrix(true, true);
    const rotation = actor.getWorldQuaternion(new THREE.Quaternion());
    if (!isFiniteQuaternion(rotation)) return { held };
    const axis = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(rotation).normalize();
    const rawHeight = context?.height ?? player?.avatar?.height;
    return {
      held, rig, actor, hand, axis,
      height: Number.isFinite(rawHeight) && rawHeight > 0 ? rawHeight : 1.6,
      forward: axis(0, 0, 1),
      outward: axis(-1, 0, 0), // the avatar's right hand side
      shoulder: upper.getWorldPosition(new THREE.Vector3())
    };
  }

  function setVisible(player, visible) {
    const rig = player?.avatar?.bones || player?.avatar?.defaultParts;
    const hand = rig?.rightHand?.bone ?? rig?.rightHand;
    if (!hand?.isObject3D) return false;
    heldBy(hand).root.visible = Boolean(visible);
    return true;
  }

  function hold(player = null) {
    return {
      duration: 86400,
      blendTime: CONTINUOUS,
      showHands: true,
      grip: () => 0.6,
      aim(_time, context = null) {
        const pose = resolvePose(player, context);
        if (pose.held) {
          pose.held.root.visible = true;
          pose.held.holding = true;
        }
        if (!pose.rig) return {};
        const bend = elbowBend(pose);
        return {
          rightTarget: wristFor({ ...pose, center: holdCenter(pose), palm: HOLD_PALM, bend }),
          rightBend: bend, rightPalm: HOLD_PALM, weight: 1
        };
      }
    };
  }

  // from is where the object is picked up from (its center). In reverse it is put back there.
  function move(player, from, reverse) {
    const target = from ? new THREE.Vector3(from.x, from.y, from.z) : null;
    // 0: holding pose, 1: hand at the object
    const reaching = time => smooth(time, 0.08, 0.45) * (1 - smooth(time, 0.55, 0.98));
    return {
      // The motion takes 1.05 s; the rest keeps the arm up until the next action takes over.
      duration: 1.4,
      blendTime: CONTINUOUS,
      showHands: true,
      face: from ? { x: from.x, z: from.z } : undefined,
      grip: time => 0.6 * (reverse ? 1 - smooth(time, 0.44, 0.56) : smooth(time, 0.4, 0.5)),
      body: time => Number.isFinite(time) ? { lean: 24 * reaching(time), crouch: 0.32 * reaching(time) } : {},
      aim(time, context = null) {
        if (!Number.isFinite(time)) return {};
        const pose = resolvePose(player, context);
        if (pose.held) {
          pose.held.root.visible = reverse ? time < 0.5 : time >= 0.5;
          pose.held.holding = !reverse;
        }
        if (!target || !pose.rig) return {};
        const reach = reaching(time);
        const center = holdCenter(pose).lerp(target, reach);
        if (!isFiniteVector3(center)) return {};
        // Turn the palm from upturned to downturned through the thumb-up side.
        const angle = Math.atan2(HOLD_PALM[0], HOLD_PALM[1]) * (1 - reach) + Math.PI * reach;
        const palm = [Math.sin(angle), Math.cos(angle), 0.15 * (reach * 2 - 1)];
        const bend = elbowBend(pose);
        return {
          rightTarget: wristFor({ ...pose, center, palm, bend }), rightBend: bend, rightPalm: palm,
          weight: reverse ? 1 - smooth(time, 0.72, 1.04) : smooth(time, 0, 0.3)
        };
      }
    };
  }

  function eat(player = null) {
    const mouthBaselines = new WeakMap();

    return {
      duration: 2.25,
      blendTime: CONTINUOUS,
      showHands: true,
      // Apply after AvatarController's normal expression update, otherwise idle/joy expressions overwrite chewing.
      facePose(time, context = null) {
        if (!Number.isFinite(time)) return;
        const firstBite = 0.82 * smooth(time, 0.48, 0.55) * (1 - smooth(time, 0.68, 0.78));
        const chewEnvelope = smooth(time, 0.82, 0.98) * (1 - smooth(time, 1.72, 1.94));
        const chewBeat = Math.sin((time - 0.88) * Math.PI * 2 * 2.7);
        const chewOpen = 0.12 + 0.28 * Math.max(0, chewBeat) + 0.08 * Math.max(0, -chewBeat);
        const swallow = 0.2 * smooth(time, 1.72, 1.86) * (1 - smooth(time, 1.9, 2.02));
        const mouthOpen = Math.max(firstBite, chewOpen * chewEnvelope, swallow);
        if (!Number.isFinite(mouthOpen)) return;
        setChewPose(context?.actor ?? player?.group, mouthOpen, player, mouthBaselines);
      },
      grip: time => 0.6 * (1 - smooth(time, 1.9, 2.2)),
      body: time => {
        if (!Number.isFinite(time)) return {};
        const lift = smooth(time, 0.12, 0.62) * (1 - smooth(time, 1.82, 2.2));
        const chew = smooth(time, 0.82, 0.98) * (1 - smooth(time, 1.72, 1.94));
        const chewBeat = Math.sin((time - 0.88) * Math.PI * 2 * 2.7);
        return { lean: lift * 4 + chewBeat * 0.55 * chew };
      },
      aim(time, context = null) {
        if (!Number.isFinite(time)) return {};
        const pose = resolvePose(player, context);
        const { held } = pose;
        if (held) {
          eating?.(held, time);
          held.root.visible = time < 2.08;
        }
        if (!pose.rig?.rightLowerArm) return {};
        const face = resolveFace(pose.rig, pose.actor, pose.height);
        if (!face) return {};
        const { height } = pose;
        const radius = held.root.getWorldScale(new THREE.Vector3()).x * modelRadius;
        const bite = smooth(time, 0.46, 0.56) * (1 - smooth(time, 0.64, 0.78));
        const chew = smooth(time, 0.7, 0.95);
        const chewBeat = Math.sin((time - 0.88) * Math.PI * 2 * 2.7);
        // The object's near side meets the lips on the bite, then drops below them while chewing.
        const atMouth = face.mouth.clone()
          .addScaledVector(face.forward, radius * (1.35 - 0.45 * bite) + height * 0.012 * chew)
          .add(new THREE.Vector3(0, -height * chew * (0.042 - 0.002 * chewBeat), 0));
        const raise = smooth(time, 0.08, 0.46) * (1 - smooth(time, 1.8, 2.15));
        const center = holdCenter(pose).lerp(atMouth, raise);
        // Swing out around the face instead of cutting through the chin.
        center.addScaledVector(pose.forward, height * 0.05 * Math.sin(Math.PI * raise));
        if (!isFiniteVector3(center)) return {};
        const palm = HOLD_PALM.map((value, axis) => THREE.MathUtils.lerp(value, [0.25, 0.15, -1][axis], raise));
        const bend = elbowBend(pose);
        const weight = (held.holding ? 1 : smooth(time, 0, 0.24)) * (1 - smooth(time, 1.95, 2.24));
        if (time > 2.1) held.holding = false;
        return { rightTarget: wristFor({ ...pose, center, palm, bend }), rightBend: bend, rightPalm: palm, weight };
      }
    };
  }

  return {
    hold,
    pickUp: (player = null, from = null) => move(player, from, false),
    putBack: (player = null, to = null) => move(player, to, true),
    eat,
    setVisible
  };
}
