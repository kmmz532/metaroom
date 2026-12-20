import * as THREE from 'three';

const clamp01 = value => THREE.MathUtils.clamp(Number(value) || 0, 0, 1);
const smooth = (value, from, to) => THREE.MathUtils.smoothstep(value, from, to);
const quaternion = (x, y, z) =>
  new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'XYZ'));

function validPoint(point) {
  return Array.isArray(point) && point.length === 3 && point.every(Number.isFinite);
}

// A network-safe hand action: its path is plain data, while each avatar solves
// the same reach against its own rig. This is important for differently sized VRMs.
export function createCasinoReachAction(params = {}) {
  const duration = THREE.MathUtils.clamp(Number(params.duration) || 1.2, 0.45, 4);
  const path = (Array.isArray(params.path) ? params.path : [])
    .filter(entry => Array.isArray(entry) && Number.isFinite(entry[0]) && validPoint(entry[1]))
    .map(([at, point]) => [clamp01(at), point.slice()])
    .sort((a, b) => a[0] - b[0]);
  const fallback = validPoint(params.target) ? params.target.slice() : [0, 1, 0];
  if (!path.length || path[0][0] > 0) path.unshift([0, fallback.slice()]);
  if (path[path.length - 1][0] < 1) path.push([1, fallback.slice()]);
  const releaseAt = THREE.MathUtils.clamp(Number(params.releaseAt) || 0.78, 0.25, 0.96);
  const face = params.face && Number.isFinite(params.face.x) && Number.isFinite(params.face.z)
    ? { x: params.face.x, z: params.face.z }
    : { x: fallback[0], z: fallback[2] };
  const target = new THREE.Vector3();

  function sample(progress) {
    const t = clamp01(progress);
    let index = 1;
    while (index < path.length && t > path[index][0]) index++;
    const previous = path[Math.max(0, index - 1)];
    const next = path[Math.min(path.length - 1, index)];
    const span = Math.max(1e-5, next[0] - previous[0]);
    const amount = smooth((t - previous[0]) / span, 0, 1);
    return target.set(
      THREE.MathUtils.lerp(previous[1][0], next[1][0], amount),
      THREE.MathUtils.lerp(previous[1][1], next[1][1], amount),
      THREE.MathUtils.lerp(previous[1][2], next[1][2], amount)
    );
  }

  return {
    duration,
    blendTime: 0.14,
    showHands: true,
    face,
    aim(time) {
      const progress = clamp01(time / duration);
      const envelope = smooth(progress, 0, 0.14) * (1 - smooth(progress, 0.9, 1));
      return {
        rightTarget: sample(progress).clone(),
        rightBend: new THREE.Vector3(0, -1, 0.12),
        rightPalm: [0, 0, 1],
        weight: envelope
      };
    },
    grip(time) {
      const progress = clamp01(time / duration);
      return 0.92 * smooth(progress, 0.12, 0.28) * (1 - smooth(progress, releaseAt, 0.96));
    },
    body(time) {
      const progress = clamp01(time / duration);
      const lean = Number.isFinite(params.lean) ? params.lean : 7;
      const envelope = smooth(progress, 0.08, 0.32) * (1 - smooth(progress, 0.76, 1));
      return { lean: lean * envelope };
    }
  };
}

// Short settling gesture played just after a guest sits on one of the VIP sofas.
// The base chair pose still controls the legs; this only softens the upper body.
export function createCasinoLoungeAction() {
  return {
    duration: 2.25,
    blendTime: 0.28,
    joints(time) {
      const settle = smooth(time, 0.08, 0.52) * (1 - smooth(time, 1.72, 2.18));
      return {
        spine: quaternion(-0.055 * settle, 0, 0),
        chest: quaternion(-0.035 * settle, 0, 0),
        leftUpperArm: quaternion(0, 0, 0.13 * settle),
        rightUpperArm: quaternion(0, 0, -0.13 * settle),
        leftLowerArm: quaternion(-0.10 * settle, 0, 0),
        rightLowerArm: quaternion(-0.10 * settle, 0, 0)
      };
    }
  };
}

const ACTIONS = Object.freeze({
  slotPull: ['ai-casino-slot-pull', createCasinoReachAction],
  rouletteBet: ['ai-casino-roulette-bet', createCasinoReachAction],
  blackjackReceive: ['ai-casino-blackjack-receive', createCasinoReachAction],
  loungeSettle: ['ai-casino-lounge-settle', createCasinoLoungeAction]
});

export function createCasinoAnimations({ register, player } = {}) {
  const play = (name, params = {}) => {
    const entry = ACTIONS[name];
    if (!entry || !player?.playEmote) return false;
    const [id, factory] = entry;
    const definition = factory(params);
    player.playEmote(id, definition, params);
    return true;
  };

  for (const [id, factory] of Object.values(ACTIONS)) {
    register?.(id, params => factory(params || {}));
  }
  return { play };
}

// A small in-world dealer. It is deliberately built from ordinary Three.js
// meshes so it works with the sample's existing renderer and needs no new asset.
export function createCasinoDealer(parent, origin) {
  const root = new THREE.Group();
  // Stand beside the blackjack table, next to the open entrance aisle.
  root.position.set(origin.x - 8.05, 0, origin.z - 19.35);
  parent.add(root);

  const jacket = new THREE.MeshStandardMaterial({ color: 0x172033, roughness: 0.82 });
  const jacketEdge = new THREE.MeshStandardMaterial({ color: 0x303d55, roughness: 0.75 });
  const shirt = new THREE.MeshStandardMaterial({ color: 0xf4ead8, roughness: 0.9 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xc9906d, roughness: 0.86 });
  const hair = new THREE.MeshStandardMaterial({ color: 0x211b1b, roughness: 0.95 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xc99a43, metalness: 0.42, roughness: 0.42 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x11131a, roughness: 0.86 });

  const part = (geometry, material, parentObject, position, scale = null) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    if (scale) mesh.scale.set(...scale);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parentObject.add(mesh);
    return mesh;
  };

  part(new THREE.CylinderGeometry(0.31, 0.38, 1.02, 14), jacket, root, [0, 1.34, 0]);
  part(new THREE.CylinderGeometry(0.105, 0.16, 0.74, 10), shirt, root, [0, 1.43, 0.205]);
  part(new THREE.BoxGeometry(0.10, 0.24, 0.035), gold, root, [0, 1.47, 0.302]);
  part(new THREE.SphereGeometry(0.245, 18, 14), skin, root, [0, 2.08, 0.02]);
  part(new THREE.SphereGeometry(0.25, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.48), hair, root, [0, 2.17, 0]);
  part(new THREE.SphereGeometry(0.025, 8, 6), dark, root, [-0.082, 2.10, 0.235]);
  part(new THREE.SphereGeometry(0.025, 8, 6), dark, root, [0.082, 2.10, 0.235]);
  part(new THREE.ConeGeometry(0.055, 0.13, 8), skin, root, [0, 2.04, 0.255], [1, 1, 0.7]);
  part(new THREE.BoxGeometry(0.13, 0.075, 0.045), gold, root, [0, 1.78, 0.28]);
  for (const side of [-1, 1]) {
    part(new THREE.CylinderGeometry(0.105, 0.12, 0.72, 10), dark, root, [side * 0.17, 0.39, 0.015]);
    part(new THREE.CylinderGeometry(0.12, 0.12, 0.11, 10), jacket, root, [side * 0.17, 0.76, 0.015]);
  }

  const arm = side => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.34, 1.72, 0.02);
    root.add(shoulder);
    part(new THREE.CylinderGeometry(0.085, 0.105, 0.43, 10), jacketEdge, shoulder, [0, -0.21, 0]);
    const elbow = new THREE.Group();
    elbow.position.y = -0.40;
    shoulder.add(elbow);
    part(new THREE.CylinderGeometry(0.07, 0.085, 0.39, 10), jacket, elbow, [0, -0.19, 0]);
    part(new THREE.SphereGeometry(0.075, 10, 8), skin, elbow, [0, -0.42, 0]);
    return { shoulder, elbow };
  };
  const left = arm(-1), right = arm(1);

  let gesture = 'idle';
  let gestureTime = 0;
  const greet = () => { gesture = 'welcome'; gestureTime = 0; };
  const deal = () => { gesture = 'deal'; gestureTime = 0; };

  function update(dt, elapsed) {
    if (gesture !== 'idle') {
      gestureTime += dt;
      const duration = gesture === 'welcome' ? 1.55 : 1.35;
      if (gestureTime >= duration) gesture = 'idle';
    }
    const active = gesture === 'idle' ? 0 : gestureTime / (gesture === 'welcome' ? 1.55 : 1.35);
    const reach = gesture === 'idle' ? 0 : smooth(active, 0.12, 0.48) * (1 - smooth(active, 0.72, 1));
    const wave = gesture === 'welcome' ? Math.sin(gestureTime * 13) * 0.18 * (1 - smooth(active, 0.74, 1)) : 0;

    root.position.y = Math.sin(elapsed * 1.4) * 0.008;
    root.rotation.y = Math.sin(elapsed * 0.55) * 0.025;
    right.shoulder.rotation.set(-0.08 - reach * (gesture === 'welcome' ? 0.82 : 1.12), 0, -0.12 - wave);
    right.elbow.rotation.set(-reach * 0.34 + wave * 0.7, 0, 0);
    left.shoulder.rotation.set(-0.05 - reach * (gesture === 'deal' ? 0.8 : 0.12), 0, 0.10);
    left.elbow.rotation.set(-reach * 0.22, 0, 0);
  }

  return { group: root, greet, deal, update };
}
