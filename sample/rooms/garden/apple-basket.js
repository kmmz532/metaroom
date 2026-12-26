import { EntityObject } from 'metaroom';
import { createHandItem } from 'metaroom/avatar/hand-item.js';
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

const FRUIT_RADIUS = 0.105; // radius of the held fruit before it is scaled to the hand
function createHeldApple() {
  const apple = new THREE.Group();
  apple.name = 'garden-held-apple';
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
  return { root: apple, fruit, bite };
}

// The same definitions are used by local, remote and AI avatars.
const heldApple = createHandItem({
  radius: FRUIT_RADIUS,
  create: createHeldApple,
  eating({ fruit, bite }, time) {
    const bitten = THREE.MathUtils.smoothstep(time, 0.48, 0.62);
    fruit.scale.set(1 - bitten * 0.1, 1.06 - bitten * 0.08, 0.94 - bitten * 0.14);
    bite.visible = time >= 0.58 && time < 2.08;
  }
});
const inBasket = position => position && { x: position.x, y: position.y + 0.13, z: position.z };
export const setHeldAppleVisible = heldApple.setVisible;
export const createAppleHoldingAction = heldApple.hold;
export const createAppleEatingAction = heldApple.eat;
export const createApplePickupAction = (player, basket) => heldApple.pickUp(player, inBasket(basket));
export const createAppleReturnAction = (player, basket) => heldApple.putBack(player, inBasket(basket));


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
