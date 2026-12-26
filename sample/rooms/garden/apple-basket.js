import { EntityObject } from 'metaroom';
import { reachHand, twistToPalm } from 'metaroom/avatar/pose.js';
import * as THREE from 'three';

export const APPLE_COUNT = 3;
export const APPLE_EAT_ACTION_ID = 'garden-eat-apple';
export const APPLE_PICKUP_ACTION_ID = 'garden-pickup-apple';
export const APPLE_RETURN_ACTION_ID = 'garden-return-apple';
export const APPLE_HOLD_ACTION_ID = 'garden-hold-apple';

// Rules shared by everyone in the room: how many apples are left and who holds one.
export class AppleBasket extends EntityObject {
  static state = { remaining: APPLE_COUNT, holders: [] };
  static actions = {
    take: { reach: 1.6 },
    putBack: { reach: 1.6 },
    refill: { reach: 1.6 },
    // A held apple can be eaten anywhere, and the companion eats away from its player.
    eat: { reach: Infinity },
    feedCompanion: { reach: Infinity }
  };

  heldBy(id) { return this.state.holders.includes(id); }
  take(player) {
    if (this.heldBy(player.id) || this.state.remaining < 1) return this.refuse('object.unavailable');
    this.state.remaining--;
    this.state.holders.push(player.id);
  }
  putBack(player) {
    if (this.#release(player)) this.state.remaining++;
  }
  eat(player) { this.#release(player); }
  refill() {
    if (this.state.remaining === 0) this.state.remaining = APPLE_COUNT;
  }
  feedCompanion() {
    if (this.state.remaining > 0) this.state.remaining--;
  }
  playerLeft(player) { this.putBack(player); }
  #release({ id }) {
    const index = this.state.holders.indexOf(id);
    if (index >= 0) this.state.holders.splice(index, 1);
    return index >= 0;
  }
}

// An apple silhouette: broad shoulders, a narrower base and a dimple around the stem.
function createFruitGeometry(radius, widthSegments, heightSegments) {
  const geometry = new THREE.SphereGeometry(radius, widthSegments, heightSegments);
  const positions = geometry.attributes.position;
  for (let vertex = 0; vertex < positions.count; vertex++) {
    const x = positions.getX(vertex), y = positions.getY(vertex), z = positions.getZ(vertex);
    const height = y / radius;
    const lobe = 1 + 0.02 * Math.cos(Math.atan2(z, x) * 5) * Math.max(0, -height);
    const shoulder = 1 + 0.08 * Math.exp(-(((height - 0.28) / 0.34) ** 2));
    const taper = 1 - 0.2 * Math.max(0, -height) ** 2.2;
    const dimple = 0.22 * (Math.max(0, height - 0.72) / 0.28) ** 2;
    positions.setXYZ(vertex, x * lobe * shoulder * taper, y - dimple * radius, z * lobe * shoulder * taper);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function clampAppleCount(value) {
  return Number.isInteger(value) ? Math.max(0, Math.min(APPLE_COUNT, value)) : APPLE_COUNT;
}

// A small woven basket with three separately removable apples.
export function createAppleBasket(parent, position = { x: 15.5, y: 0.4, z: -42.35 }) {
  const root = new THREE.Group();
  root.position.set(position.x, position.y, position.z);
  root.scale.setScalar(0.82);
  parent.add(root);


  // Fine procedural fiber grain, repeated across the wicker without image downloads.
  const wickerData = new Uint8Array(64 * 64 * 4);
  const fruitData = new Uint8Array(128 * 128 * 4);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const i = (y * 64 + x) * 4;
    const grain = Math.sin(x * 0.72 + Math.sin(y * 0.21) * 2) * 10 + Math.cos(y * 0.63) * 7;
    wickerData[i] = 150 + grain;
    wickerData[i + 1] = 94 + grain * 0.68;
    wickerData[i + 2] = 48 + grain * 0.38;
    wickerData[i + 3] = 255;
  }
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const i = (y * 128 + x) * 4;
    const spot = Math.sin(x * 17.13 + y * 9.71) > 0.985 ? 18 : 0;
    const blush = Math.max(0, Math.sin(x * 0.055 + y * 0.027)) * 12;
    fruitData[i] = 190 + blush - spot;
    fruitData[i + 1] = 38 + blush * 0.55 + spot * 0.3;
    fruitData[i + 2] = 34 + blush * 0.35;
    fruitData[i + 3] = 255;
  }
  const wickerTexture = new THREE.DataTexture(wickerData, 64, 64, THREE.RGBAFormat);
  wickerTexture.wrapS = wickerTexture.wrapT = THREE.RepeatWrapping;
  wickerTexture.repeat.set(2, 2);
  wickerTexture.colorSpace = THREE.SRGBColorSpace;
  wickerTexture.needsUpdate = true;
  const fruitTexture = new THREE.DataTexture(fruitData, 128, 128, THREE.RGBAFormat);
  fruitTexture.colorSpace = THREE.SRGBColorSpace;
  fruitTexture.needsUpdate = true;

  const wicker = new THREE.MeshStandardMaterial({ color: 0xffffff, map: wickerTexture, roughness: 0.94 });
  const wickerLight = new THREE.MeshStandardMaterial({ color: 0xc18a4e, map: wickerTexture, roughness: 0.84 });
  const wickerDark = new THREE.MeshStandardMaterial({ color: 0x754522, map: wickerTexture, roughness: 0.94 });
  const baseMaterial = new THREE.MeshStandardMaterial({ color: 0x704321, roughness: 0.9 });
  const liningMaterial = new THREE.MeshStandardMaterial({ color: 0xe6c98e, roughness: 1, side: THREE.DoubleSide });
  const liningFoldMaterial = new THREE.MeshStandardMaterial({ color: 0xd6b878, roughness: 0.98 });
  const appleCalx = new THREE.MeshStandardMaterial({ color: 0x6b4a2d, roughness: 0.9 });
  const leafVeinMaterial = new THREE.MeshStandardMaterial({ color: 0x9bb85a, roughness: 0.82 });
  const appleMaterials = [
    new THREE.MeshStandardMaterial({ color: 0xffffff, map: fruitTexture, roughness: 0.38 }),
    new THREE.MeshStandardMaterial({ color: 0xffb58e, map: fruitTexture, roughness: 0.38 }),
    new THREE.MeshStandardMaterial({ color: 0xe88a86, map: fruitTexture, roughness: 0.38 })
  ];
  const stemMaterial = new THREE.MeshStandardMaterial({ color: 0x5d3b22, roughness: 0.9 });
  const leafMaterial = new THREE.MeshStandardMaterial({ color: 0x477c37, roughness: 0.7 });

  const addMesh = (geometry, material, x, y, z, target = root) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    target.add(mesh);
    return mesh;
  };

  // Open, slightly flared basket body.
  const bodyGeometry = new THREE.LatheGeometry([
    new THREE.Vector2(0.19, 0.015),
    new THREE.Vector2(0.235, 0.035),
    new THREE.Vector2(0.265, 0.12),
    new THREE.Vector2(0.305, 0.215),
    new THREE.Vector2(0.31, 0.24)
  ], 36);
  addMesh(bodyGeometry, wicker, 0, 0, 0);
  addMesh(new THREE.CylinderGeometry(0.205, 0.205, 0.035, 32), baseMaterial, 0, 0.025, 0);
  const foot = addMesh(new THREE.TorusGeometry(0.198, 0.012, 7, 40), wickerDark, 0, 0.025, 0);
  foot.rotation.x = Math.PI / 2;
  const lining = addMesh(new THREE.CircleGeometry(0.205, 36), liningMaterial, 0, 0.047, 0);
  lining.rotation.x = -Math.PI / 2;
  const innerLining = addMesh(new THREE.LatheGeometry([
    new THREE.Vector2(0.19, 0.045), new THREE.Vector2(0.205, 0.09),
    new THREE.Vector2(0.235, 0.16), new THREE.Vector2(0.265, 0.215)
  ], 36), liningMaterial, 0, 0, 0);
  innerLining.material = liningMaterial;
  // Soft folded cloth peeking over the rim, like a real fruit basket liner.
  for (let i = 0; i < 32; i++) {
    const angle = i / 32 * Math.PI * 2;
    const fold = addMesh(new THREE.SphereGeometry(0.018, 8, 6), liningFoldMaterial,
      Math.cos(angle) * 0.267, 0.207 + (i % 2) * 0.006, Math.sin(angle) * 0.267);
    fold.scale.set(0.72, 0.72, 1.45);
    fold.rotation.y = -angle;
  }

  // Woven bands and upright ribs.
  for (const [radius, y, thickness] of [[0.25, 0.09, 0.008], [0.28, 0.16, 0.008], [0.31, 0.235, 0.012]]) {
    const band = addMesh(new THREE.TorusGeometry(radius, thickness, 7, 40), wickerLight, 0, y, 0);
    band.rotation.x = Math.PI / 2;
  }
  const ribGeometry = new THREE.CylinderGeometry(0.009, 0.011, 0.19, 6);
  for (let i = 0; i < 18; i++) {
    const angle = (i / 18) * Math.PI * 2;
    const radius = 0.267;
    const rib = addMesh(ribGeometry, i % 2 ? wickerLight : wicker,
      Math.cos(angle) * radius, 0.13, Math.sin(angle) * radius);
    rib.rotation.z = Math.cos(angle) * 0.08;
    rib.rotation.x = Math.sin(angle) * 0.08;
  }
  // Fine interlaced horizontal strands make the basket read as woven, not molded.
  for (let row = 0; row < 7; row++) {
    const y = 0.065 + row * 0.027;
    const radius = 0.232 + row * 0.011;
    const points = [];
    for (let step = 0; step <= 144; step++) {
      const angle = step / 144 * Math.PI * 2;
      const wave = Math.sin(angle * 9 + row * Math.PI) * 0.006;
      points.push(new THREE.Vector3(
        Math.cos(angle) * (radius + wave),
        y + Math.sin(angle * 9 + row * Math.PI) * 0.006,
        Math.sin(angle) * (radius + wave)
      ));
    }
    addMesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 144, 0.006, 5, true),
      row % 2 ? wickerLight : wickerDark, 0, 0, 0);
  }
  // Two wrapped rim cords and a fine braided edge.
  const rim = addMesh(new THREE.TorusGeometry(0.309, 0.018, 9, 48), wickerLight, 0, 0.235, 0);
  rim.rotation.x = Math.PI / 2;
  const innerRim = addMesh(new THREE.TorusGeometry(0.292, 0.007, 6, 48), wickerDark, 0, 0.226, 0);
  innerRim.rotation.x = Math.PI / 2;
  const braidPoints = [];
  for (let step = 0; step <= 192; step++) {
    const angle = step / 192 * Math.PI * 2;
    const radius = 0.309 + Math.sin(angle * 24) * 0.004;
    braidPoints.push(new THREE.Vector3(Math.cos(angle) * radius,
      0.235 + Math.cos(angle * 24) * 0.004, Math.sin(angle) * radius));
  }
  addMesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(braidPoints), 192, 0.0045, 5, true), wickerDark, 0, 0, 0);
  for (const x of [-0.255, 0.255]) {
    const mount = addMesh(new THREE.SphereGeometry(0.027, 10, 8), wickerDark, x, 0.22, -0.19);
    mount.scale.set(0.8, 1.2, 0.7);
  }

  // Two slim, parallel wicker rods make the handle feel hand-bound rather than molded.
  const handleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.27, 0.18, -0.19),
    new THREE.Vector3(-0.25, 0.4, -0.19),
    new THREE.Vector3(-0.13, 0.57, -0.19),
    new THREE.Vector3(0, 0.61, -0.19),
    new THREE.Vector3(0.13, 0.57, -0.19),
    new THREE.Vector3(0.25, 0.4, -0.19),
    new THREE.Vector3(0.27, 0.18, -0.19)
  ]);
  addMesh(new THREE.TubeGeometry(handleCurve, 36, 0.012, 7, false), wickerLight, 0, 0, 0);
  const handleAccent = handleCurve.clone();
  handleAccent.points.forEach(point => { point.z += 0.025; });
  addMesh(new THREE.TubeGeometry(handleAccent, 36, 0.007, 6, false), wickerDark, 0, 0, 0);
  // Opposing diagonal wicker strands cross the uprights and horizontal bands.
  for (const direction of [-1, 1]) {
    const points = [];
    for (let step = 0; step <= 180; step++) {
      const progress = step / 180;
      const angle = direction * progress * Math.PI * 8;
      const radius = 0.232 + progress * 0.078;
      points.push(new THREE.Vector3(Math.cos(angle) * radius,
        0.055 + progress * 0.175, Math.sin(angle) * radius));
    }
    addMesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 180, 0.0048, 5, false),
      direction > 0 ? wickerLight : wickerDark, 0, 0, 0);
  }

  const apples = [];
  const stemGeometry = new THREE.CylinderGeometry(0.005, 0.008, 0.05, 7);
  const leafGeometry = new THREE.SphereGeometry(0.034, 12, 8);
  const veinGeometry = new THREE.CylinderGeometry(0.0018, 0.0018, 0.047, 5);
  // A loose, overlapping cluster: vary spacing, height, tilt and scale rather than using a grid.
  const appleSpots = [
    { x: -0.082, z: 0.05, y: 0.066, rotation: -0.48, tiltX: -0.13, tiltZ: 0.18, scale: 0.68 },
    { x: 0.088, z: 0.024, y: 0.07, rotation: 0.31, tiltX: 0.19, tiltZ: -0.12, scale: 0.63 },
    { x: -0.004, z: -0.098, y: 0.066, rotation: 0.76, tiltX: -0.08, tiltZ: -0.2, scale: 0.66 }
  ];
  appleSpots.forEach((spot, index) => {
    const apple = new THREE.Group();
    apple.position.set(spot.x, spot.y, spot.z);
    apple.rotation.set(spot.tiltX, spot.rotation, spot.tiltZ);
    apple.scale.setScalar(spot.scale);
    root.add(apple);
    const geometry = createFruitGeometry(0.12, 28, 20);
    const fruit = addMesh(geometry, appleMaterials[index], 0, 0.075, 0, apple);
    fruit.scale.set(1, 1.08, 0.96);
    // The fruit stays clean red; avoid separate blush patches that look like foreign blobs.
    const stem = addMesh(stemGeometry, stemMaterial, 0, 0.188, 0, apple);
    stem.rotation.z = index % 2 ? -0.18 : 0.16;
    const leaf = addMesh(leafGeometry, leafMaterial, 0.032, 0.195, 0.018, apple);
    leaf.scale.set(1.45, 0.3, 0.62);
    leaf.rotation.z = -0.38;
    const vein = addMesh(veinGeometry, leafVeinMaterial, 0.032, 0.196, 0.018, apple);
    vein.scale.y = 0.72;
    vein.rotation.z = -0.38;
    const calyx = addMesh(new THREE.SphereGeometry(0.012, 8, 6), appleCalx, 0, -0.04, 0, apple);
    calyx.scale.set(1, 0.35, 1);
    apples.push(apple);
  });

  let remaining = APPLE_COUNT;
  function setRemaining(value) {
    remaining = clampAppleCount(value);
    apples.forEach((apple, index) => { apple.visible = index < remaining; });
    return remaining;
  }

  return {
    root,
    apples,
    setRemaining,
    get remaining() { return remaining; },
    dispose() {
      const geometries = new Set();
      root.traverse(object => { if (object.geometry) geometries.add(object.geometry); });
      root.removeFromParent();
      for (const geometry of geometries) geometry.dispose();
      for (const material of [wicker, wickerLight, wickerDark, baseMaterial, liningMaterial, liningFoldMaterial, appleCalx, leafVeinMaterial, ...appleMaterials, stemMaterial, leafMaterial])
        material.dispose();
      wickerTexture.dispose();
      fruitTexture.dispose();
    }
  };
}

// Each avatar's eating action definition is resolved every frame, so keep its held prop by hand bone.
const heldApples = new WeakMap();
const FRUIT_RADIUS = 0.105; // radius of the held fruit before it is scaled to the hand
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
function getHeldApple(hand) {
  let apple = heldApples.get(hand);
  if (apple) return apple;
  apple = new THREE.Group();
  apple.name = 'garden-held-apple';
  apple.scale.setScalar(DEFAULT_HELD_RADIUS / FRUIT_RADIUS);
  const heldFruitPixels = new Uint8Array(64 * 64 * 4);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const i = (y * 64 + x) * 4;
    const speckle = Math.sin(x * 13.7 + y * 8.3) > 0.985 ? 18 : 0;
    const warmth = Math.max(0, Math.sin(x * 0.12 + y * 0.06)) * 12;
    heldFruitPixels[i] = 194 + warmth - speckle;
    heldFruitPixels[i + 1] = 42 + warmth * 0.55 + speckle * 0.25;
    heldFruitPixels[i + 2] = 36 + warmth * 0.3;
    heldFruitPixels[i + 3] = 255;
  }
  const heldFruitTexture = new THREE.DataTexture(heldFruitPixels, 64, 64, THREE.RGBAFormat);
  heldFruitTexture.colorSpace = THREE.SRGBColorSpace;
  heldFruitTexture.needsUpdate = true;
  const skin = new THREE.MeshStandardMaterial({ color: 0xffffff, map: heldFruitTexture, roughness: 0.38 });
  const stem = new THREE.MeshStandardMaterial({ color: 0x604024, roughness: 0.9 });
  const leaf = new THREE.MeshStandardMaterial({ color: 0x477c37, roughness: 0.75 });
  const flesh = new THREE.MeshStandardMaterial({ color: 0xf5d99a, roughness: 0.78 });
  const fruitGeometry = createFruitGeometry(FRUIT_RADIUS, 24, 18);
  const fruit = new THREE.Mesh(fruitGeometry, skin);
  fruit.scale.set(1, 1.06, 0.94);
  apple.add(fruit);
  const stemMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.007, 0.035, 6), stem);
  stemMesh.position.y = 0.105;
  apple.add(stemMesh);
  const leafMesh = new THREE.Mesh(new THREE.SphereGeometry(0.028, 12, 8), leaf);
  leafMesh.position.set(0.025, 0.105, 0.012);
  leafMesh.scale.set(1.55, 0.3, 0.62);
  leafMesh.rotation.z = -0.35;
  apple.add(leafMesh);
  const leafVein = new THREE.Mesh(new THREE.CylinderGeometry(0.0015, 0.0015, 0.038, 5),
    new THREE.MeshStandardMaterial({ color: 0x9bb85a, roughness: 0.82 }));
  leafVein.position.set(0.025, 0.106, 0.014);
  leafVein.rotation.z = -0.35;
  apple.add(leafVein);
  const bite = new THREE.Mesh(new THREE.SphereGeometry(0.046, 12, 10), flesh);
  // The apple's +Z faces away from the palm, which is the side turned to the mouth.
  bite.position.set(0, 0.01, 0.088);
  bite.scale.set(1, 0.82, 0.35);
  bite.visible = false;
  apple.add(bite);
  apple.traverse(object => {
    if (object.isMesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });
  hand.add(apple);
  apple.visible = false;
  heldApples.set(hand, { root: apple, fruit, bite, holding: false });
  return heldApples.get(hand);
}


// Rest the fruit on the palm: past the wrist toward the finger bases, and out of the palm by its radius.
export function positionHeldApple(hand, rig) {
  const landmark = resolveAppleHandLandmark(rig);
  if (!landmark || !hasFiniteTransformChain(hand)) return null;
  hand.updateWorldMatrix(true, false);
  const toHand = hand.matrixWorld.clone().invert();
  const held = getHeldApple(hand);
  const { root } = held;
  const center = hand.getWorldPosition(new THREE.Vector3()).addScaledVector(landmark.direction, landmark.offset);
  const radius = landmark.radius;
  if (landmark.palm) {
    center.addScaledVector(landmark.palm, radius * 1.1);
    // Stem toward the thumb, bitten side away from the palm.
    const z = landmark.palm.clone().transformDirection(toHand);
    const y = landmark.direction.clone().cross(landmark.palm).transformDirection(toHand);
    if (y.lengthSq() > 1e-8) root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z).normalize(), y, z));
  }
  center.applyMatrix4(toHand);
  if (!isFiniteVector3(center)) return null;
  root.position.copy(center);
  root.scale.setScalar(radius / FRUIT_RADIUS / hand.getWorldScale(new THREE.Vector3()).x);
  return held;
}

const limbPose = new WeakMap();
// The wrist position that puts the held apple's center at `center` with the palm facing `palm`
// (actor space). The offset from wrist to apple turns with the forearm, so solve the arm a few times
// and restore it; the avatar pose then applies the same targets.
function wristForApple({ rig, actor, hand, center, palm, bend }) {
  const upper = rig.rightUpperArm.bone;
  const lower = rig.rightLowerArm?.bone;
  const target = center.clone();
  if (!lower) return target;
  const saved = limbPose.get(hand) ?? { upper: new THREE.Quaternion(), lower: new THREE.Quaternion() };
  limbPose.set(hand, saved);
  saved.upper.copy(upper.quaternion);
  saved.lower.copy(lower.quaternion);
  const apple = getHeldApple(hand).root;
  const wrist = new THREE.Vector3();
  const offset = new THREE.Vector3();
  for (let i = 0; i < 4; i++) {
    if (!reachHand(upper, lower, hand, target, 1, bend)) break;
    twistToPalm(lower, hand, rig.rightPalm, palm, 1, actor);
    hand.updateWorldMatrix(true, false);
    apple.updateWorldMatrix(false, false);
    offset.setFromMatrixPosition(apple.matrixWorld).sub(wrist.setFromMatrixPosition(hand.matrixWorld));
    target.copy(center).sub(offset);
  }
  upper.quaternion.copy(saved.upper);
  lower.quaternion.copy(saved.lower);
  upper.updateWorldMatrix(false, true);
  return target;
}

// Rig landmarks shared by every apple action, or null when the avatar cannot be posed.
function resolveApplePose(player, context) {
  const rig = context?.rig ?? (player?.avatar?.bones || player?.avatar?.defaultParts);
  const actor = context?.actor ?? player?.group;
  const hand = rig?.rightHand?.bone ?? rig?.rightHand;
  const held = hand?.isObject3D ? positionHeldApple(hand, rig) ?? getHeldApple(hand) : null;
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
// In front of the chest on the right side, the fruit resting on the upturned palm.
const HOLD_PALM = [0.55, 0.8, -0.15];
const holdCenter = ({ shoulder, forward, outward, height }) => shoulder.clone()
  .addScaledVector(forward, height * 0.135).addScaledVector(outward, height * 0.012).add(new THREE.Vector3(0, -height * 0.075, 0));
const elbowBend = ({ axis }) => axis(-0.45, -1, -0.25);

export function setHeldAppleVisible(player, visible) {
  const rig = player?.avatar?.bones || player?.avatar?.defaultParts;
  const hand = rig?.rightHand?.bone ?? rig?.rightHand;
  if (!hand?.isObject3D) return false;
  getHeldApple(hand).root.visible = Boolean(visible);
  return true;
}

// Pick up, hold, eat and return follow one another without lowering the arm, so each action
// starts and ends at the holding pose and fades by its own weight instead of the emote blend.
const CONTINUOUS = 0.001;
const smooth = (value, from, to) => THREE.MathUtils.smoothstep(value, from, to);

export function createAppleHoldingAction(player = null) {
  return {
    duration: 86400,
    blendTime: CONTINUOUS,
    showHands: true,
    grip: () => 0.6,
    aim(_time, context = null) {
      const pose = resolveApplePose(player, context);
      if (pose.held) {
        pose.held.root.visible = true;
        pose.held.holding = true;
      }
      if (!pose.rig) return {};
      const bend = elbowBend(pose);
      return {
        rightTarget: wristForApple({ ...pose, center: holdCenter(pose), palm: HOLD_PALM, bend }),
        rightBend: bend, rightPalm: HOLD_PALM, weight: 1
      };
    }
  };
}

export function createApplePickupAction(player = null, basketPosition = null, reverse = false) {
  const pickup = basketPosition
    ? new THREE.Vector3(basketPosition.x, basketPosition.y + 0.13, basketPosition.z)
    : null;
  // 0: holding pose, 1: hand in the basket
  const inBasket = time => smooth(time, 0.08, 0.45) * (1 - smooth(time, 0.55, 0.98));
  return {
    // The motion takes 1.05 s; the rest keeps the arm up until the next action takes over.
    duration: 1.4,
    blendTime: CONTINUOUS,
    showHands: true,
    face: basketPosition ? { x: basketPosition.x, z: basketPosition.z } : undefined,
    grip: time => 0.6 * (reverse ? 1 - smooth(time, 0.44, 0.56) : smooth(time, 0.4, 0.5)),
    body: time => Number.isFinite(time) ? { lean: 24 * inBasket(time), crouch: 0.32 * inBasket(time) } : {},
    aim(time, context = null) {
      if (!Number.isFinite(time)) return {};
      const pose = resolveApplePose(player, context);
      if (pose.held) {
        pose.held.root.visible = reverse ? time < 0.5 : time >= 0.5;
        pose.held.holding = !reverse;
      }
      if (!pickup || !pose.rig) return {};
      const reach = inBasket(time);
      const center = holdCenter(pose).lerp(pickup, reach);
      if (!isFiniteVector3(center)) return {};
      // Turn the palm from upturned to downturned through the thumb-up side.
      const angle = Math.atan2(HOLD_PALM[0], HOLD_PALM[1]) * (1 - reach) + Math.PI * reach;
      const palm = [Math.sin(angle), Math.cos(angle), 0.15 * (reach * 2 - 1)];
      const bend = elbowBend(pose);
      return {
        rightTarget: wristForApple({ ...pose, center, palm, bend }), rightBend: bend, rightPalm: palm,
        weight: reverse ? 1 - smooth(time, 0.72, 1.04) : smooth(time, 0, 0.3)
      };
    }
  };
}

// Reusable hand-to-mouth motion. The same definition is used by local, remote and AI avatars.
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

function resolveFace(rig, actor, height) {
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
export const resolveAppleFaceLandmark = (rig, actor, height = 1.6) =>
  resolveFace(rig, actor, Number.isFinite(height) && height > 0 ? height : 1.6)?.mouth ?? null;

export function resolveAppleHandLandmark(rig) {
  const wrist = rig?.rightHand?.bone ?? rig?.rightHand;
  if (!wrist?.isObject3D || !hasFiniteTransformChain(wrist)) return null;
  wrist.updateWorldMatrix(true, false);
  const wristPosition = wrist.getWorldPosition(new THREE.Vector3());
  if (!isFiniteVector3(wristPosition)) return null;

  // Aim from the wrist toward the bases of the fingers, not along the forearm.
  // The forearm axis points back into the arm and made the fruit look detached from the grip.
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

function setAppleChewPose(actor, openAmount, player, baselines) {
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

export function createAppleEatingAction(player = null) {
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
      setAppleChewPose(context?.actor ?? player?.group, mouthOpen, player, mouthBaselines);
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
      const pose = resolveApplePose(player, context);
      const { held } = pose;
      if (held) {
        const bitten = smooth(time, 0.48, 0.62);
        held.fruit.scale.set(1 - bitten * 0.1, 1.06 - bitten * 0.08, 0.94 - bitten * 0.14);
        held.bite.visible = time >= 0.58 && time < 2.08;
        held.root.visible = time < 2.08;
      }
      if (!pose.rig?.rightLowerArm) return {};
      const face = resolveFace(pose.rig, pose.actor, pose.height);
      if (!face) return {};
      const { height } = pose;
      const radius = held.root.getWorldScale(new THREE.Vector3()).x * FRUIT_RADIUS;
      const bite = smooth(time, 0.46, 0.56) * (1 - smooth(time, 0.64, 0.78));
      const chew = smooth(time, 0.7, 0.95);
      const chewBeat = Math.sin((time - 0.88) * Math.PI * 2 * 2.7);
      // The fruit's near side meets the lips on the bite, then drops below them while chewing.
      const eating = face.mouth.clone()
        .addScaledVector(face.forward, radius * (1.35 - 0.45 * bite) + height * 0.012 * chew)
        .add(new THREE.Vector3(0, -height * chew * (0.042 - 0.002 * chewBeat), 0));
      const raise = smooth(time, 0.08, 0.46) * (1 - smooth(time, 1.8, 2.15));
      const center = holdCenter(pose).lerp(eating, raise);
      // Swing out around the face instead of cutting through the chin.
      center.addScaledVector(pose.forward, height * 0.05 * Math.sin(Math.PI * raise));
      if (!isFiniteVector3(center)) return {};
      const palm = HOLD_PALM.map((value, axis) => THREE.MathUtils.lerp(value, [0.25, 0.15, -1][axis], raise));
      const bend = elbowBend(pose);
      const weight = (held.holding ? 1 : smooth(time, 0, 0.24)) * (1 - smooth(time, 1.95, 2.24));
      if (time > 2.1) held.holding = false;
      return { rightTarget: wristForApple({ ...pose, center, palm, bend }), rightBend: bend, rightPalm: palm, weight };
    }
  };
}

// A small ambient AI activity. MetAI visits the basket only while in auto mode,
// eats one apple, then returns to its normal garden behavior for a while.
export function createAppleBasketAiGame({
  ai,
  basket, // { remaining, feedCompanion() }
  position,
  room,
  world,
  now = () => performance.now(),
  radius = 7,
  reach = 0.9,
  duration = 2.25,
  cooldown = 45000
}) {
  let state = 'idle';
  let elapsed = 0;
  let consumed = false;
  let cooldownUntil = 0;
  const target = { x: position.x, z: position.z };
  const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const rest = () => {
    state = 'cooldown';
    elapsed = 0;
    cooldownUntil = now() + cooldown;
  };

  return {
    active() {
      const companion = ai?.();
      const actor = companion?.actor?.();
      if (!actor || room?.() !== 'garden') {
        if (state === 'eating') rest();
        return false;
      }
      if (state === 'eating') return true;
      if (companion.isAuto?.() !== true) return false;
      if (state === 'cooldown') {
        if (now() < cooldownUntil) return false;
        state = 'idle';
      }
      return basket.remaining > 0 && distance(actor.position, target) <= radius;
    },
    paused: () => false,
    update(body, _order, dt, { people = [] } = {}) {
      if (state === 'idle' && distance(body.position, target) <= reach) {
        if (basket.remaining > 0) {
          state = 'eating';
          elapsed = 0;
          consumed = false;
        } else rest();
      }
      if (state === 'eating') {
        elapsed += Math.max(0, Number.isFinite(dt) ? dt : 0);
        if (!consumed && elapsed >= 0.62) {
          basket.feedCompanion();
          consumed = true;
        }
        const finished = elapsed >= duration;
        if (finished) rest();
        return {
          goal: target,
          reach,
          face: target,
          friend: people[0],
          order: 'wait',
          action: finished ? {} : { id: APPLE_EAT_ACTION_ID, expression: 'joy' }
        };
      }
      return { goal: target, reach, face: target, friend: people[0], order: 'wait', action: {} };
    },
    world,
    leave() {
      if (state === 'eating') rest();
    }
  };
}
