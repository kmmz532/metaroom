import * as THREE from 'three';
import { surface, surfaceUV } from 'metaroom/surfaces.js';

const NETWORK_CABLE_ITEM_ID = 'network-lan-cable';
const NETWORK_CABLE_EMOTE_ID = 'network-hold-lan-cable';
const heldNetworkCables = new WeakMap();

function createHeldNetworkCable(hand) {
  let held = heldNetworkCables.get(hand);
  if (held) return held;

  const root = new THREE.Group();
  root.name = 'ai-network-held-lan-cable';
  root.visible = false;

  const wire = new THREE.MeshStandardMaterial({ color: 0x2385bd, roughness: 0.62 });
  const boot = new THREE.MeshStandardMaterial({ color: 0x26343c, roughness: 0.78 });
  const plug = new THREE.MeshStandardMaterial({ color: 0xd3dedb, metalness: 0.12, roughness: 0.28 });
  const contacts = new THREE.MeshStandardMaterial({ color: 0xc79b53, metalness: 0.58, roughness: 0.34 });
  const latch = new THREE.MeshStandardMaterial({ color: 0xe7ece5, metalness: 0.18, roughness: 0.32 });

  const add = (geometry, material, px, py, pz) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(px, py, pz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };

  // A real RJ45-style plug is pinched between the fingers; the lead hangs below the palm.
  add(new THREE.BoxGeometry(0.066, 0.056, 0.078), boot, 0, 0, -0.075);
  add(new THREE.BoxGeometry(0.061, 0.047, 0.115), plug, 0, -0.002, 0.012);
  add(new THREE.BoxGeometry(0.027, 0.009, 0.061), latch, 0, 0.027, 0.018);
  for (let i = 0; i < 8; i++) {
    add(new THREE.BoxGeometry(0.0042, 0.003, 0.022), contacts,
      -0.025 + i * 0.0071, -0.026, 0.061);
  }
  const cableCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.005, -0.108),
    new THREE.Vector3(0.045, -0.025, -0.15),
    new THREE.Vector3(0.055, -0.12, -0.19),
    new THREE.Vector3(0.015, -0.20, -0.17),
    new THREE.Vector3(-0.035, -0.16, -0.13),
    new THREE.Vector3(0, -0.08, -0.11)
  ]);
  const looseLead = add(new THREE.TubeGeometry(cableCurve, 32, 0.014, 8, false), wire, 0, 0, 0);

  // A small rubber strain-relief sleeve makes the cable-to-plug junction readable.
  add(new THREE.CylinderGeometry(0.027, 0.032, 0.07, 10), boot, 0, 0.018, -0.12)
    .rotation.x = Math.PI / 2;
  hand.add(root);
  held = { root, looseLead, anchor: null };
  heldNetworkCables.set(hand, held);
  return held;
}

function positionHeldNetworkCable(hand, rig) {
  if (!hand?.isObject3D) return false;
  hand.updateWorldMatrix(true, false);
  const handRotation = hand.getWorldQuaternion(new THREE.Quaternion());
  if (![handRotation.x, handRotation.y, handRotation.z, handRotation.w].every(Number.isFinite) ||
      handRotation.lengthSq() < 1e-8) return false;

  const wrist = hand.getWorldPosition(new THREE.Vector3());
  const fingerBases = (rig?.rightFingers ?? [])
    .filter(finger => finger?.segment === 0 && finger.bone?.isObject3D)
    .map(finger => finger.bone.getWorldPosition(new THREE.Vector3()))
    .filter(point => [point.x, point.y, point.z].every(Number.isFinite));
  const fingerDirection = new THREE.Vector3();
  if (fingerBases.length) {
    for (const point of fingerBases) fingerDirection.add(point);
    fingerDirection.divideScalar(fingerBases.length).sub(wrist);
  } else {
    fingerDirection.set(0, 0, 1).applyQuaternion(handRotation);
  }
  if (fingerDirection.lengthSq() < 1e-8) return false;
  fingerDirection.normalize();

  const inverse = handRotation.clone().invert();
  const localFinger = fingerDirection.applyQuaternion(inverse).normalize();
  const localDown = new THREE.Vector3(0, -1, 0).applyQuaternion(inverse);
  localDown.addScaledVector(localFinger, -localDown.dot(localFinger));
  if (localDown.lengthSq() < 1e-8) localDown.set(0, 1, 0);
  localDown.normalize();
  const localSide = localDown.clone().cross(localFinger).normalize();
  const localPalmDown = localFinger.clone().cross(localSide).normalize();

  const { root } = createHeldNetworkCable(hand);
  const basis = new THREE.Matrix4().makeBasis(localSide, localPalmDown, localFinger);
  root.position.copy(localFinger).multiplyScalar(0.035);
  root.quaternion.setFromRotationMatrix(basis);
  return true;
}

function setHeldNetworkCableAnchor(player, anchor) {
  const rig = player?.avatar?.bones || player?.avatar?.defaultParts;
  const hand = rig?.rightHand?.bone ?? rig?.rightHand;
  if (!hand?.isObject3D) return false;
  const held = createHeldNetworkCable(hand);
  held.anchor = anchor?.isVector3 ? anchor.clone() : null;
  return true;
}

function updateHeldNetworkCable(player) {
  const rig = player?.avatar?.bones || player?.avatar?.defaultParts;
  const hand = rig?.rightHand?.bone ?? rig?.rightHand;
  if (!hand?.isObject3D) return;
  const held = heldNetworkCables.get(hand);
  if (!held?.root.visible || !held.looseLead) return;
  const { looseLead, anchor, root } = held;
  if (!anchor) {
    looseLead.visible = true;
    return;
  }
  hand.updateWorldMatrix(true, false);
  root.updateWorldMatrix(true, false);
  const localAnchor = root.worldToLocal(anchor.clone());
  const start = new THREE.Vector3(0, 0.005, -0.108);
  const delta = localAnchor.clone().sub(start);
  const distance = delta.length();
  const sag = Math.min(0.48, distance * 0.12);
  const down = new THREE.Vector3(0, -1, 0)
    .applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()).invert());
  const curve = new THREE.CatmullRomCurve3([
    start,
    start.clone().lerp(localAnchor, 0.28).addScaledVector(down, sag * 0.45),
    start.clone().lerp(localAnchor, 0.62).addScaledVector(down, sag),
    localAnchor
  ]);
  const previous = looseLead.geometry;
  looseLead.geometry = new THREE.TubeGeometry(curve, Math.max(24, Math.ceil(distance * 28)), 0.014, 8, false);
  previous.dispose();
}

function setHeldNetworkCableVisible(player, visible) {
  const rig = player?.avatar?.bones || player?.avatar?.defaultParts;
  const hand = rig?.rightHand?.bone ?? rig?.rightHand;
  if (!hand?.isObject3D) return false;
  const { root } = createHeldNetworkCable(hand);
  if (visible) positionHeldNetworkCable(hand, rig);
  root.visible = Boolean(visible);
  return true;
}

function createNetworkCableHoldingAction(player) {
  const shoulder = new THREE.Vector3();
  const target = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const actorRotation = new THREE.Quaternion();
  return {
    duration: 86400,
    blendTime: 0.18,
    showHands: true,
    grip: () => 0.98,
    aim(_time, context = null) {
      const rig = context?.rig ?? (player?.avatar?.bones || player?.avatar?.defaultParts);
      const actor = context?.actor ?? player?.group;
      const hand = rig?.rightHand?.bone ?? rig?.rightHand;
      if (hand?.isObject3D) {
        const { root } = createHeldNetworkCable(hand);
        positionHeldNetworkCable(hand, rig);
        root.visible = true;
      }
      const upperArm = rig?.rightUpperArm?.bone ?? rig?.rightUpperArm;
      if (!upperArm?.isObject3D || !actor?.isObject3D) return {};
      actor.updateWorldMatrix(true, true);
      actor.getWorldQuaternion(actorRotation);
      if (![actorRotation.x, actorRotation.y, actorRotation.z, actorRotation.w].every(Number.isFinite) ||
          actorRotation.lengthSq() < 1e-8) return {};
      actorRotation.normalize();
      forward.set(0, 0, 1).applyQuaternion(actorRotation).normalize();
      right.set(1, 0, 0).applyQuaternion(actorRotation).normalize();
      upperArm.getWorldPosition(shoulder);
      const height = Number.isFinite(context?.height) && context.height > 0
        ? context.height : (player?.avatar?.height ?? 1.6);
      target.copy(shoulder)
        .addScaledVector(forward, height * 0.125)
        .addScaledVector(right, height * 0.105);
      target.y -= height * 0.075;
      return {
        rightTarget: target,
        rightBend: forward.clone().add(new THREE.Vector3(0, -1, 0)).normalize(),
        rightPalm: [0, -1, 0.18],
        weight: 1
      };
    }
  };
}

function releaseNetworkCable(player) {
  setHeldNetworkCableVisible(player, false);
  player?.handItems?.release?.(NETWORK_CABLE_ITEM_ID);
  if (player?.emote?.id === NETWORK_CABLE_EMOTE_ID) player.playEmote?.(null, null);
}

export function installNetworkLab({ x, z, group, canvasTexture, exhibit, hooks, text, colliders, localPlayer = null, nameplate }) {
  // Architectural palette: warm plaster, mineral floor, timber worktop and painted steel.
  const finish = (color, kind, options = {}) => surface(new THREE.MeshStandardMaterial({
    color, roughness: 0.88, ...options
  }), kind);
  const wall = finish(0xd9d9d1, 'plaster');
  const wallPanel = finish(0xb5bfbd, 'panel');
  const featurePanel = finish(0x263946, 'panel', { roughness: 0.72, metalness: 0.12 });
  const ceiling = finish(0xe1e3de, 'ceiling');
  const floor = finish(0xa8afb0, 'concrete');
  const rubber = finish(0x394750, 'velvet');
  const steel = finish(0x66737a, 'steel', { metalness: 0.28, roughness: 0.62 });
  const blackSteel = finish(0x202a31, 'steel', { metalness: 0.24, roughness: 0.7 });
  const deskWood = finish(0x98734d, 'wood', { roughness: 0.82 });
  const brass = finish(0xb58a4c, 'brass', { metalness: 0.42, roughness: 0.48 });
  const socket = finish(0x111a20, 'velvet');
  const serverMat = finish(0x283641, 'panel', { metalness: 0.18, roughness: 0.66 });
  const switchMat = finish(0x354752, 'panel', { metalness: 0.2, roughness: 0.58 });
  const lightFrame = finish(0x6b7779, 'steel', { metalness: 0.18, roughness: 0.5 });
  const tileLine = finish(0x65757a, 'steel', { metalness: 0.08, roughness: 0.84 });
  const accent = finish(0x3f8290, 'panel', { metalness: 0.12, roughness: 0.58 });

  const addMesh = (geometry, mat, dx, y, dz, ry = 0) => {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.set(x + dx, y, z + dz);
    mesh.rotation.y = ry;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const box = (dx, y, dz, w, h, d, mat, ry = 0) => {
    const geometry = new THREE.BoxGeometry(w, h, d);
    if (mat.userData.surface) surfaceUV(geometry, mat);
    return addMesh(geometry, mat, dx, y, dz, ry);
  };
  // Room shell. The main entrance remains open on the east side.
  box(-41, -0.1, -18, 22, 0.2, 18, floor);
  box(-41, 0.014, -18, 21.3, 0.025, 17.3, floor);
  box(-52, 2, -18, 0.3, 4, 18.3, wall);
  box(-41, 2, -27, 21.7, 4, 0.3, wall);
  box(-41, 2, -9, 21.7, 4, 0.3, wall);
  box(-30, 2, -23.475, 0.3, 4, 7.35, wall);
  box(-30, 2, -12.525, 0.3, 4, 7.35, wall);
  box(-41, 3.98, -18, 21.8, 0.12, 17.8, ceiling);

  // Open portal entrance: only slim side jambs and a light canopy frame the passage.
  const entranceSteel = finish(0x66747a, 'steel', { metalness: 0.26, roughness: 0.54 });
  const entranceDark = finish(0x34434a, 'steel', { metalness: 0.16, roughness: 0.68 });
  for (const dz of [-19.82, -16.18]) {
    box(-29.82, 1.94, dz, 0.14, 3.88, 0.14, entranceSteel);
    box(-29.72, 1.96, dz, 0.025, 3.45, 0.025, brass);
  }
  box(-29.82, 3.86, -18, 0.148, 0.16, 3.82, entranceSteel);

  // There are deliberately no door leaves or glass across the opening.
  // The 3.6 m structural opening remains visually and physically unobstructed.
  // Slim canopy: enough to identify the entrance, without a heavy gate-like fascia.
  box(-28.68, 3.58, -18, 1.78, 0.13, 4.34, entranceDark);
  box(-28.68, 3.50, -18, 1.55, 0.035, 4.12, deskWood);
  box(-27.78, 3.28, -18, 0.128, 0.48, 4.32, entranceSteel);
  for (const dz of [-20.08, -15.92]) {
    box(-27.78, 1.72, dz, 0.12, 3.44, 0.12, entranceSteel);
    box(-28.20, 3.19, dz, 0.84, 0.08, 0.08, entranceSteel);
    colliders.push({
      minX: x - 27.86, maxX: x - 27.70,
      minZ: z + dz - 0.08, maxZ: z + dz + 0.08, topY: 3.5
    });
  }
  // A flush threshold line marks the change of floor finish; it is not a raised step.
  box(-29.72, 0.016, -18, 0.045, 0.024, 3.18, brass);
  for (const dz of [-19.2, -16.8]) {
    const fixture = addMesh(new THREE.BoxGeometry(0.22, 0.025, 0.12),
      new THREE.MeshBasicMaterial({ color: 0xffedcf }), -28.42, 3.42, dz);
    fixture.material.toneMapped = false;
    const light = new THREE.PointLight(0xffe6c8, 5, 3.5, 2);
    light.position.set(x - 28.42, 3.24, z + dz);
    group.add(light);
  }

  // Painted circuit traces underfoot and a glowing topology mural, so the
  // room reads as a network space rather than a plain office.
  const circuitFloor = addMesh(new THREE.PlaneGeometry(21.3, 17.3),
    new THREE.MeshStandardMaterial({
      roughness: 0.8,
      map: canvasTexture(1024, 832, (ctx, w, h) => {
        const gradient = ctx.createLinearGradient(0, 0, w, h);
        gradient.addColorStop(0, '#8d9a9c');
        gradient.addColorStop(0.5, '#a8afb0');
        gradient.addColorStop(1, '#7e8b8d');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(23,90,110,0.5)';
        ctx.lineWidth = 3;
        for (let i = 0; i < 46; i++) {
          const sx = (i * 173 + 40) % w, sy = (i * 211 + 30) % h;
          const mx = sx + ((i * 37) % 5 - 2) * 56;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(mx, sy);
          ctx.lineTo(mx, sy + ((i * 53) % 5 - 2) * 56);
          ctx.stroke();
          ctx.fillStyle = 'rgba(181,138,76,0.85)';
          ctx.beginPath();
          ctx.arc(sx, sy, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(63,130,144,0.8)';
          ctx.beginPath();
          ctx.arc(mx, sy + ((i * 53) % 5 - 2) * 56, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      })
    }), -41, 0.03, -18);
  circuitFloor.rotation.x = -Math.PI / 2;
  const mural = addMesh(new THREE.PlaneGeometry(10.5, 2.5),
    new THREE.MeshBasicMaterial({
      map: canvasTexture(1024, 256, (ctx, w, h) => {
        const gradient = ctx.createLinearGradient(0, 0, w, h);
        gradient.addColorStop(0, '#0e2233');
        gradient.addColorStop(0.55, '#14324a');
        gradient.addColorStop(1, '#0a2a3a');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, w, h);
        const nodes = [
          [0.08, 0.55, '#7dd3fc', 'SERVER'], [0.3, 0.3, '#5eead4', 'SWITCH'],
          [0.3, 0.78, '#f2d58a', 'SERVER'], [0.52, 0.5, '#f472b6', 'SWITCH'],
          [0.74, 0.28, '#a78bfa', 'CUSTOMER'], [0.74, 0.74, '#9ce3bc', 'PC'],
          [0.93, 0.5, '#ffd166', 'CLOUD']
        ];
        ctx.strokeStyle = 'rgba(125,211,252,0.65)';
        ctx.lineWidth = 3;
        for (const [a, b] of [[0, 1], [2, 1], [1, 3], [3, 4], [3, 5], [3, 6], [4, 6]]) {
          ctx.beginPath();
          ctx.moveTo(nodes[a][0] * w, nodes[a][1] * h);
          ctx.lineTo(nodes[b][0] * w, nodes[b][1] * h);
          ctx.stroke();
        }
        for (const [nx, ny, color, label] of nodes) {
          const glow = ctx.createRadialGradient(nx * w, ny * h, 2, nx * w, ny * h, 34);
          glow.addColorStop(0, color);
          glow.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = glow;
          ctx.fillRect(nx * w - 34, ny * h - 34, 68, 68);
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(nx * w, ny * h, 11, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#e8f4f8';
          ctx.font = 'bold 21px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(label, nx * w, ny * h + 38);
        }
        ctx.fillStyle = 'rgba(232,244,248,0.9)';
        ctx.font = 'bold 26px Georgia';
        ctx.textAlign = 'left';
        ctx.fillText('NETWORK TOPOLOGY', 26, 40);
      })
    }), -41, 2.35, -9.17, Math.PI);
  mural.castShadow = false;

  // Continuous wall base, panel joints and corner protection.
  for (const dz of [-26.78, -9.22]) {
    box(-41, 0.42, dz, 21.15, 0.78, 0.11, wallPanel);
    box(-41, 0.84, dz, 21.15, 0.055, 0.14, accent);
    box(-41, 3.58, dz, 21.15, 0.12, 0.12, wallPanel);
    box(-41, 3.48, dz, 21.15, 0.025, 0.07, brass);
  }
  box(-51.78, 0.42, -18, 0.12, 0.78, 17.15, wallPanel);
  box(-51.78, 0.84, -18, 0.14, 0.055, 17.15, accent);
  // The lower wall panels stop at both jambs; nothing bridges the doorway at ankle height.
  for (const [center, depth] of [[-23.19, 6.57], [-12.81, 6.77]]) {
    box(-30.22, 0.42, center, 0.12, 0.78, depth, wallPanel);
    box(-30.22, 0.84, center, 0.14, 0.055, depth, accent);
  }
  for (const dx of [-51.6, -30.4]) {
    box(dx, 1.95, -26.72, 0.14, 3.65, 0.16, steel);
    box(dx, 1.95, -9.28, 0.14, 3.65, 0.16, steel);
  }

  // A darker, acoustically panelled backing makes the equipment rack the focal point.
  box(-51.74, 2.28, -17.8, 0.13, 2.58, 8.2, featurePanel);
  for (const dz of [-21.7, -19.75, -17.8, -15.85, -13.9]) {
    box(-51.64, 2.28, dz, 0.08, 2.45, 0.035, steel);
  }
  box(-51.63, 3.63, -17.8, 0.09, 0.08, 8.25, brass);
  box(-51.63, 0.93, -17.8, 0.09, 0.08, 8.25, brass);

  // Ceiling grid and diffusers: six evenly spaced fixtures, not decorative neon strips.
  for (const dx of [-47.3, -41.0, -34.7]) {
    for (const dz of [-22.2, -13.8]) {
      box(dx, 3.86, dz, 2.55, 0.08, 0.82, lightFrame);
      const diffuser = addMesh(new THREE.BoxGeometry(2.38, 0.035, 0.66),
        new THREE.MeshBasicMaterial({ color: 0xf5f1df }), dx, 3.805, dz);
      diffuser.material.toneMapped = false;
    }
  }
  const ambient = new THREE.HemisphereLight(0xfff7e9, 0x697780, 0.48);
  group.add(ambient);
  const rackLight = new THREE.PointLight(0xffe8c5, 24, 12, 2);
  rackLight.position.set(x - 48.1, 3.35, z - 18.0);
  group.add(rackLight);
  const deskLight = new THREE.PointLight(0xffedcf, 28, 13, 2);
  deskLight.position.set(x - 36.5, 3.25, z - 22.8);
  group.add(deskLight);

  // Practical floor plan: a marked rack bay, cable-preparation bay and an unobstructed aisle.
  box(-48.2, 0.035, -18, 6.8, 0.07, 7.7, rubber);
  box(-48.2, 0.075, -18, 6.55, 0.018, 7.45, featurePanel);
  box(-36.5, 0.035, -22.8, 6.6, 0.07, 5.4, rubber);
  box(-36.5, 0.075, -22.8, 6.35, 0.018, 5.15, wallPanel);
  // The aisle has its own finish and stays clear between both work areas.
  box(-42.3, 0.022, -18, 4.3, 0.044, 15.2, floor);
  // Subtle, warm inlays trace a single route from the rack to the workbench.
  // The first section sits on the rack mat; the remaining sections sit on the lower aisle surface.
  box(-47.0, 0.093, -18, 4.3, 0.018, 0.045, brass);
  box(-43.65, 0.057, -18, 2.5, 0.018, 0.045, brass);
  box(-42.05, 0.057, -19.85, 0.045, 0.018, 3.7, brass);
  box(-40.925, 0.057, -21.68, 2.25, 0.018, 0.045, brass);
  for (const dx of [-46.6, -44.5, -42.4]) {
    const marker = addMesh(new THREE.ConeGeometry(0.11, 0.24, 3), brass, dx, 0.09, -18.0);
    marker.rotation.z = -Math.PI / 2;
  }
  // Fine expansion joints keep the remaining floor from reading as one empty slab.
  for (const dx of [-39.5, -33.5]) {
    box(dx, 0.030, -15.6, 0.018, 0.008, 1.1, tileLine);
    box(dx, 0.030, -12.2, 0.018, 0.008, 1.1, tileLine);
  }
  for (const dz of [-24.8, -11.2]) {
    box(-31.8, 0.030, dz, 1.1, 0.008, 0.018, tileLine);
    box(-35.2, 0.030, dz, 1.1, 0.008, 0.018, tileLine);
  }

  // A reusable enamel sign. Canvas text stays crisp at room scale.
  const sign = (width, height, draw, dx, y, dz, rotation = 0) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 320;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#172833';
    ctx.fillRect(0, 0, 1024, 320);
    ctx.strokeStyle = '#b58a4c';
    ctx.lineWidth = 10;
    ctx.strokeRect(15, 15, 994, 290);
    draw(ctx);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return addMesh(new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide }),
      dx, y, dz, rotation);
  };

  // Data-center loop: customers pay while enough servers reach them through
  // a switch; earnings buy more hardware, which serves bigger customers.
  const dc = {
    funds: 500, xp: 0, servers: 2, switches: 1,
    customer: 0, progress: 0, flowing: false, congested: false,
    mode: 'none', nextIp: 12, shopItem: 'rack', boxItem: null, boxCarried: false
  };
  const customers = [
    { app: 'Webサイト', req: 1, rate: 6, duration: 25, bonus: 120, color: 0x7dd3fc },
    { app: '動画配信', req: 2, rate: 11, duration: 30, bonus: 220, color: 0xf472b6 },
    { app: 'オンラインゲーム', req: 3, rate: 17, duration: 35, bonus: 360, color: 0x5eead4 },
    { app: 'AI推論', req: 4, rate: 26, duration: 40, bonus: 600, color: 0xffd166 }
  ];
  const currentCustomer = () => customers[Math.min(dc.customer, customers.length - 1)];
  // Main status and instruction board above the cable station.
  const statusCanvas = document.createElement('canvas');
  statusCanvas.width = 1536;
  statusCanvas.height = 512;
  const statusCtx = statusCanvas.getContext('2d', { willReadFrequently: true });
  const statusTexture = new THREE.CanvasTexture(statusCanvas);
  statusTexture.colorSpace = THREE.SRGBColorSpace;
  statusTexture.anisotropy = 4;
  const statusScreen = addMesh(new THREE.PlaneGeometry(4.4, 1.0),
    new THREE.MeshBasicMaterial({ map: statusTexture, side: THREE.DoubleSide }),
    -38.2, 2.46, -26.68);
  let statusMessage = text('network.status.ready');
  const refreshStatus = () => {
    statusCtx.fillStyle = '#182a33';
    statusCtx.fillRect(0, 0, 1536, 512);
    statusCtx.strokeStyle = '#82918f';
    statusCtx.lineWidth = 8;
    statusCtx.strokeRect(12, 12, 1512, 488);
    statusCtx.textAlign = 'left';
    statusCtx.fillStyle = '#f4f1e8';
    statusCtx.font = 'bold 82px sans-serif';
    statusCtx.fillText(statusMessage, 70, 220, 1380);
    statusCtx.fillStyle = '#a9c4c0';
    statusCtx.font = 'bold 48px sans-serif';
    statusCtx.fillText('SERVER', 74, 360);
    statusCtx.fillStyle = '#d7b777';
    statusCtx.fillText('→', 560, 360);
    statusCtx.fillStyle = '#a9c4c0';
    statusCtx.fillText('SWITCH', 640, 360);
    statusCtx.fillStyle = '#d7b777';
    statusCtx.fillText('→', 1010, 360);
    statusCtx.fillStyle = '#a9c4c0';
    statusCtx.fillText('顧客', 1090, 360);
    // A little traffic graph: lively bars while a link is up, flat otherwise.
    const linked = dc.flowing;
    for (let i = 0; i < 24; i++) {
      const height = linked ? 24 + ((i * 37 + statusMessage.length * 13) % 70) : 6;
      statusCtx.fillStyle = linked ? '#37d38a' : '#3d525c';
      statusCtx.fillRect(1240 + i * 11, 400 - height, 7, height);
    }
    statusCtx.fillStyle = '#8fb8b2';
    statusCtx.font = 'bold 38px sans-serif';
    statusCtx.textAlign = 'left';
    const customer = currentCustomer();
    statusCtx.fillText(
      '資金 ' + Math.floor(dc.funds) + '円  顧客 ' + customer.app +
      '（サーバー' + customer.req + '台）' +
      (dc.flowing ? ' 稼働中 ' + Math.floor(dc.progress / customer.duration * 100) + '%' : ' 未接続') +
      (dc.congested ? ' 混雑!' : ''),
      70, 462);
    statusTexture.needsUpdate = true;
  };
  const setStatus = message => {
    statusMessage = message;
    refreshStatus();
  };
  refreshStatus();

  // One short sign is enough; the architecture should explain the entrance.
  sign(3.2, 0.34, ctx => {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f4f1e8';
    ctx.font = 'bold 74px sans-serif';
    ctx.fillText('ネットワーク実習室', 512, 202);
  }, -27.70, 3.28, -18, Math.PI / 2);

  // 19-inch rack: mounted close to the west wall, with its equipment face looking into the room.
  const rackShift = -2.5;
  const rackBox = (dx, y, dz, w, h, d, mat) => box(dx + rackShift, y, dz, w, h, d, mat);
  const rackMesh = (geometry, mat, dx, y, dz, ry = 0) =>
    addMesh(geometry, mat, dx + rackShift, y, dz, ry);
  rackBox(-47.55, 1.95, -17.8, 1.45, 3.82, 4.35, blackSteel);
  rackBox(-47.55, 3.91, -17.8, 1.72, 0.16, 4.48, steel);
  rackBox(-47.55, 0.12, -17.8, 1.72, 0.24, 4.48, steel);
  // One pair of front uprights only. The previous duplicate rails overlapped each other.
  for (const dz of [-19.92, -15.68]) {
    rackBox(-46.56, 1.98, dz, 0.12, 3.56, 0.12, steel);
    for (let i = 0; i < 13; i++) rackBox(-46.48, 0.48 + i * 0.25, dz, 0.035, 0.055, 0.055, brass);
  }
  // Recessed service vents and unit marks stay on the rack's rear panel, clear of device faces.
  for (let i = 0; i < 14; i++) {
    rackBox(-47.55, 0.56 + i * 0.22, -20.0, 1.05, 0.025, 0.018, steel);
  }

  // Server, with a visible front fascia, drive bays, cooling slots and ETH0.
  rackBox(-47.35, 1.17, -18.8, 1.12, 0.66, 1.9, serverMat);
  rackBox(-46.77, 1.18, -18.8, 0.045, 0.48, 1.72, blackSteel);
  rackBox(-46.72, 1.18, -18.8, 0.06, 0.18, 0.25, socket);
  const serverLed = new THREE.MeshStandardMaterial({
    color: 0x34443e, emissive: 0x06110e, emissiveIntensity: 0.18
  });
  rackMesh(new THREE.SphereGeometry(0.055, 10, 8), serverLed, -46.64, 1.35, -18.48);
  rackBox(-46.68, 1.18, -19.55, 0.07, 0.24, 0.45, brass);
  for (let i = 0; i < 8; i++) {
    rackBox(-46.74, 1.18, -19.42 + i * 0.105, 0.025, 0.025, 0.055, steel);
  }
  for (const dz of [-19.28, -18.92]) rackBox(-46.74, 1.18, dz, 0.025, 0.12, 0.22, blackSteel);

  // L2 switch and four distinct RJ45 ports. The socket openings are not buried inside the chassis.
  rackBox(-47.35, 2.55, -16.8, 1.12, 0.56, 1.9, switchMat);
  rackBox(-46.77, 2.55, -16.8, 0.045, 0.4, 1.72, blackSteel);
  const switchLeds = [];
  const switchPortZ = [-17.55, -17.1, -16.65, -16.2];
  for (let i = 0; i < switchPortZ.length; i++) {
    const pz = switchPortZ[i];
    rackBox(-46.72, 2.55, pz, 0.06, 0.18, 0.25, socket);
    const led = new THREE.MeshStandardMaterial({
      color: 0x34443e, emissive: 0x06110e, emissiveIntensity: 0.18
    });
    rackMesh(new THREE.SphereGeometry(0.045, 8, 6), led, -46.63, 2.68, pz - 0.19);
    switchLeds.push(led);
    // Small brass port number below each socket.
    rackBox(-46.74, 2.40, pz, 0.026, 0.045, 0.18, brass);
  }

  const rackPlate = (width, height, label, sub, dx, y, dz) => sign(width, height, ctx => {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f4f1e8';
    ctx.font = 'bold 54px sans-serif';
    ctx.fillText(label, 512, 122);
    ctx.fillStyle = '#9ad6d7';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(sub, 512, 242);
  }, dx + rackShift, y, dz, Math.PI / 2);
  rackPlate(1.8, 0.42, 'サーバー', 'ETH0', -46.70, 1.88, -18.8);
  rackPlate(2.0, 0.38, 'L2スイッチ', '4ポート', -46.70, 3.08, -16.8);

  // Stacked server units (left column) and a second switch (right column).
  // Units beyond the starting set are ghost outlines until purchased.
  const serverUnitYs = [1.18, 1.76, 2.34, 2.92];
  const serverLeds = [serverLed];
  const serverUnitGroups = [null];
  const ghostMat = new THREE.MeshStandardMaterial({
    color: 0x7dd3fc, transparent: true, opacity: 0.16, roughness: 0.4,
    emissive: 0x1d5f8a, emissiveIntensity: 0.35, depthWrite: false
  });
  const buildServerUnit = (index, y) => {
    const unitGroup = new THREE.Group();
    unitGroup.position.set(x - 49.85, y, z - 18.8);
    group.add(unitGroup);
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.5, 1.9), serverMat);
    body.castShadow = true; body.receiveShadow = true;
    unitGroup.add(body);
    const face = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.38, 1.72), blackSteel);
    face.position.x = 0.58;
    unitGroup.add(face);
    const port = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.25), socket);
    port.position.x = 0.63;
    unitGroup.add(port);
    const led = new THREE.MeshStandardMaterial({
      color: 0x34443e, emissive: 0x06110e, emissiveIntensity: 0.18
    });
    const ledMesh = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), led);
    ledMesh.position.set(0.66, 0.14, 0.32);
    unitGroup.add(ledMesh);
    for (const dz of [-0.55, -0.25]) {
      const bay = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.3, 0.2), steel);
      bay.position.set(0.61, 0, dz);
      unitGroup.add(bay);
    }
    const ghost = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.5, 1.9), ghostMat);
    ghost.position.copy(unitGroup.position);
    group.add(ghost);
    serverLeds[index] = led;
    serverUnitGroups[index] = { unitGroup, ghost };
  };
  for (let i = 1; i < 4; i++) buildServerUnit(i, serverUnitYs[i]);
  const refreshHardware = () => {
    for (let i = 1; i < 4; i++) {
      const owned = i < dc.servers;
      serverUnitGroups[i].unitGroup.visible = owned;
      serverUnitGroups[i].ghost.visible = false;
    }
    if (switchBGroup) {
      switchBGroup.unitGroup.visible = dc.switches >= 2;
      switchBGroup.ghost.visible = false;
    }
  };
  // Second switch under the first, ghosted until purchased.
  let switchBGroup = null;
  const switchBLeds = [];
  {
    const unitGroup = new THREE.Group();
    unitGroup.position.set(x - 49.85, 1.72, z - 16.8);
    group.add(unitGroup);
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.56, 1.9), switchMat);
    body.castShadow = true; body.receiveShadow = true;
    unitGroup.add(body);
    const face = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.4, 1.72), blackSteel);
    face.position.x = 0.58;
    unitGroup.add(face);
    switchPortZ.forEach(pz => {
      const port = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.25), socket);
      port.position.set(0.63, 0, pz + 16.8);
      unitGroup.add(port);
      const led = new THREE.MeshStandardMaterial({
        color: 0x34443e, emissive: 0x06110e, emissiveIntensity: 0.18
      });
      const ledMesh = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), led);
      ledMesh.position.set(0.66, 0.13, pz + 16.8 - 0.19);
      unitGroup.add(ledMesh);
      switchBLeds.push(led);
    });
    const ghost = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.56, 1.9), ghostMat);
    ghost.position.copy(unitGroup.position);
    group.add(ghost);
    switchBGroup = { unitGroup, ghost };
  }
  rackPlate(1.8, 0.36, 'サーバー群', '最大4台', -46.70, 3.28, -18.8);
  refreshHardware();

  // Patch panel and UPS fill the rack's remaining rails.
  rackBox(-47.35, 3.42, -17.8, 1.12, 0.3, 3.6, blackSteel);
  for (let i = 0; i < 12; i++) {
    rackBox(-46.74, 3.42, -19.35 + i * 0.28, 0.05, 0.13, 0.17, socket);
  }
  rackBox(-47.35, 0.52, -17.8, 1.12, 0.42, 3.6, serverMat);
  const upsDisplay = rackMesh(new THREE.PlaneGeometry(0.85, 0.24),
    new THREE.MeshBasicMaterial({
      map: canvasTexture(256, 72, (ctx, w, h) => {
        ctx.fillStyle = '#0a1f16';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#37d38a';
        ctx.font = 'bold 40px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('UPS 100%', w / 2, 50);
      })
    }), -46.76, 0.52, -17.8, Math.PI / 2);
  upsDisplay.castShadow = false;

  // Cable-preparation island: independent drawer pedestals, wood worktop and a clear front edge.
  for (const dx of [-38.18, -34.82]) {
    box(dx, 0.39, -23.35, 0.92, 0.72, 1.78, steel);
    box(dx, 0.51, -22.43, 0.70, 0.25, 0.045, featurePanel);
    box(dx, 0.54, -22.395, 0.25, 0.035, 0.025, brass);
    box(dx, 0.16, -23.35, 1.00, 0.16, 1.88, blackSteel);
  }
  box(-36.5, 0.72, -23.35, 3.0, 0.12, 0.10, blackSteel);
  box(-36.5, 0.82, -23.35, 5.15, 0.12, 2.48, deskWood);
  box(-36.5, 0.89, -23.35, 4.98, 0.035, 2.32, brass);
  // A replaceable CAT6 patch lead sits on a dark anti-static work mat.
  box(-36.5, 0.915, -23.35, 1.85, 0.025, 1.25, rubber);
  const cableCoil = new THREE.Group();
  cableCoil.position.set(x - 36.5, 0.972, z - 22.8);
  cableCoil.scale.set(1.18, 1, 1.18);
  group.add(cableCoil);
  const coilMat = new THREE.MeshStandardMaterial({ color: 0x237eae, roughness: 0.58 });
  for (const [radius, tube] of [[0.34, 0.043], [0.25, 0.039], [0.16, 0.034]]) {
    const loop = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 8, 36), coilMat);
    loop.rotation.x = Math.PI / 2;
    cableCoil.add(loop);
  }
  const plugMat = new THREE.MeshStandardMaterial({ color: 0xd6d8d3, metalness: 0.18, roughness: 0.38 });
  for (const side of [-1, 1]) {
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.13, 0.16),
      new THREE.MeshStandardMaterial({ color: 0x1c2932, roughness: 0.72 }));
    boot.position.set(side * 0.42, 0.02, 0);
    cableCoil.add(boot);
    const plug = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.11, 0.12), plugMat);
    plug.position.set(side * 0.50, 0.02, 0);
    cableCoil.add(plug);
  }

  // A small angled counter sign has a real foot and two supports; it is not floating above the desk.
  box(-36.5, 0.94, -22.16, 2.25, 0.06, 0.18, blackSteel);
  box(-37.35, 1.12, -22.16, 0.07, 0.34, 0.07, steel);
  box(-35.65, 1.12, -22.16, 0.07, 0.34, 0.07, steel);
  sign(2.1, 0.62, ctx => {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f4f1e8';
    ctx.font = 'bold 46px sans-serif';
    ctx.fillText('CAT6  /  LAN PATCH', 512, 86);
    ctx.fillStyle = '#9ad6d7';
    ctx.font = 'bold 40px sans-serif';
    ctx.fillText('ケーブル準備台', 512, 246);
  }, -36.5, 1.12, -22.16);

  // Customer uplink panel on the east wall: three app ports with app colours.
  box(-30.42, 1.72, -12.6, 0.22, 1.7, 2.3, featurePanel);
  box(-30.28, 2.62, -12.6, 0.1, 0.1, 2.4, brass);
  const customerApps = [{ app: 'ゲートウェイ', color: 0x9ce3bc }];
  const customerLeds = [];
  customerApps.forEach((entry, i) => {
    const pz = -12.6 + i * 0.75;
    box(-30.28, 1.72, pz, 0.08, 0.3, 0.34, socket);
    const led = new THREE.MeshStandardMaterial({
      color: 0x34443e, emissive: 0x06110e, emissiveIntensity: 0.18
    });
    addMesh(new THREE.SphereGeometry(0.055, 10, 8), led, -30.2, 2.02, pz);
    customerLeds.push(led);
    const dot = addMesh(new THREE.SphereGeometry(0.07, 12, 10),
      new THREE.MeshStandardMaterial({
        color: entry.color, emissive: entry.color, emissiveIntensity: 0.55, roughness: 0.3
      }), -30.2, 1.38, pz);
    dot.castShadow = false;
  });
  sign(2.0, 0.4, ctx => {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f4f1e8';
    ctx.font = 'bold 52px sans-serif';
    ctx.fillText('ゲートウェイ', 512, 190);
  }, -30.24, 2.87, -12.6, -Math.PI / 2);

  // Placement grid: six floor cells where racks can be installed, then
  // filled with server and switch units.
  const gridCells = [];
  const gridServerYs = [0.65, 1.15, 1.65, 2.15];
  const gridSwitchYs = [2.68, 3.12];
  for (const dz of [-14.9, -11.4]) {
    for (const dx of [-41, -37.5, -34]) {
      const pad = addMesh(new THREE.PlaneGeometry(3.1, 3.1),
        new THREE.MeshStandardMaterial({
          color: 0x2a9db8, transparent: true, opacity: 0.3,
          emissive: 0x1d8ab8, emissiveIntensity: 0.85, depthWrite: false
        }), dx, 0.06, dz);
      pad.rotation.x = -Math.PI / 2;
      pad.castShadow = false;
      const borderMat = new THREE.MeshStandardMaterial({
        color: 0x67e8f9, emissive: 0x22d3ee, emissiveIntensity: 1.6
      });
      for (const [bx, bz, bw, bd] of [[0, -1.55, 3.16, 0.07], [0, 1.55, 3.16, 0.07],
        [-1.55, 0, 0.07, 3.16], [1.55, 0, 0.07, 3.16]]) {
        addMesh(new THREE.BoxGeometry(bw, 0.05, bd), borderMat, dx + bx, 0.07, dz + bz);
      }
      const frame = new THREE.Group();
      frame.position.set(x + dx, 0, z + dz);
      frame.visible = false;
      group.add(frame);
      for (const [px, pz] of [[-0.56, -0.95], [0.56, -0.95], [-0.56, 0.95], [0.56, 0.95]]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.09, 3.4, 0.09), blackSteel);
        post.position.set(px, 1.7, pz);
        post.castShadow = true;
        frame.add(post);
      }
      for (const py of [0.08, 3.38]) {
        const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.1, 2.05), steel);
        shelf.position.y = py;
        frame.add(shelf);
      }
      const buildUnit = (y, isSwitch) => {
        const unit = new THREE.Group();
        unit.position.set(x + dx, y, z + dz);
        unit.visible = false;
        group.add(unit);
        const body = new THREE.Mesh(new THREE.BoxGeometry(1.12, isSwitch ? 0.36 : 0.42, 1.9),
          isSwitch ? switchMat : serverMat);
        body.castShadow = true; body.receiveShadow = true;
        unit.add(body);
        const face = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.3, 1.72), blackSteel);
        face.position.x = 0.58;
        unit.add(face);
        const led = new THREE.MeshStandardMaterial({
          color: 0x34443e, emissive: 0x06110e, emissiveIntensity: 0.18
        });
        const portCount = isSwitch ? 4 : 1;
        for (let p = 0; p < portCount; p++) {
          const pz = isSwitch ? -0.66 + p * 0.44 : 0;
          const port = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.24), socket);
          port.position.set(0.63, 0, pz);
          unit.add(port);
          const ledMesh = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), led);
          ledMesh.position.set(0.66, 0.11, pz - 0.16);
          unit.add(ledMesh);
        }
        return { unit, led };
      };
      const collider = {
        minX: x + dx, maxX: x + dx, minZ: z + dz, maxZ: z + dz, topY: 3.4
      };
      colliders.push(collider);
      gridCells.push({
        dx, dz, rack: false, servers: 0, switches: 0, frame, pad, collider,
        serverUnits: gridServerYs.map(y => buildUnit(y, false)),
        switchUnits: gridSwitchYs.map(y => buildUnit(y, true))
      });
    }
  }
  const refreshCell = cell => {
    cell.frame.visible = cell.rack;
    cell.pad.material.opacity = cell.rack ? 0.12 : 0.3;
    cell.serverUnits.forEach((entry, i) => { entry.unit.visible = i < cell.servers; });
    cell.switchUnits.forEach((entry, i) => { entry.unit.visible = i < cell.switches; });
    if (cell.rack) {
      cell.collider.minX = x + cell.dx - 0.65;
      cell.collider.maxX = x + cell.dx + 0.65;
      cell.collider.minZ = z + cell.dz - 1.05;
      cell.collider.maxZ = z + cell.dz + 1.05;
    } else {
      cell.collider.minX = cell.collider.maxX = x + cell.dx;
      cell.collider.minZ = cell.collider.maxZ = z + cell.dz;
    }
  };

  gridCells.forEach(refreshCell);
  const gridFloor = addMesh(new THREE.PlaneGeometry(10.5, 7),
    new THREE.MeshBasicMaterial({
      map: canvasTexture(1050, 700, (ctx, w, h) => {
        ctx.fillStyle = '#0a1e2e'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(56,189,248,0.28)'; ctx.lineWidth = 2;
        for (let gx = 0; gx <= w; gx += 50) {
          ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
        }
        for (let gz = 0; gz <= h; gz += 50) {
          ctx.beginPath(); ctx.moveTo(0, gz); ctx.lineTo(w, gz); ctx.stroke();
        }
        ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 10;
        for (let i = 0; i <= 3; i++) {
          ctx.beginPath(); ctx.moveTo(i * w / 3, 0); ctx.lineTo(i * w / 3, h); ctx.stroke();
        }
        for (let i = 0; i <= 2; i++) {
          ctx.beginPath(); ctx.moveTo(0, i * h / 2); ctx.lineTo(w, i * h / 2); ctx.stroke();
        }
      })
    }), -37.5, 0.04, -13.15);
  gridFloor.rotation.x = -Math.PI / 2;
  gridFloor.castShadow = false;
  const gridSign = addMesh(new THREE.PlaneGeometry(4.6, 1.05),
    new THREE.MeshBasicMaterial({
      map: canvasTexture(1024, 234, (ctx, w, h) => {
        ctx.fillStyle = '#0b2436'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 10;
        ctx.strokeRect(14, 14, w - 28, h - 28);
        ctx.fillStyle = '#a5f3fc'; ctx.textAlign = 'center';
        ctx.font = 'bold 92px sans-serif';
        ctx.fillText('配置グリッド', w / 2, 118);
        ctx.font = '52px sans-serif'; ctx.fillStyle = '#e0f2fe';
        ctx.fillText('購入端末で買って段ボールを運んで設置', w / 2, 192);
      })
    }), -37.5, 2.5, -9.32);
  gridSign.rotation.y = Math.PI;

  // Purchase terminal by the workbench: buy equipment, it arrives as a
  // cardboard box on the delivery pad, carry it to a grid cell to install.
  const shopItems = [
    { id: 'rack', price: 100, label: text('network.dc.shopRack') },
    { id: 'server', price: 150, label: text('network.dc.shopServer') },
    { id: 'switch', price: 200, label: text('network.dc.shopSwitch') }
  ];
  const terminalScreen = document.createElement('canvas');
  terminalScreen.width = 640; terminalScreen.height = 480;
  const terminalTexture = new THREE.CanvasTexture(terminalScreen);
  terminalTexture.colorSpace = THREE.SRGBColorSpace;
  const drawTerminal = () => {
    const ctx = terminalScreen.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#0b2436'; ctx.fillRect(0, 0, 640, 480);
    ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, 620, 460);
    ctx.fillStyle = '#a5f3fc'; ctx.textAlign = 'center';
    ctx.font = 'bold 64px sans-serif';
    ctx.fillText(text('network.dc.terminalTitle'), 320, 92);
    ctx.font = '44px sans-serif';
    shopItems.forEach((item, i) => {
      const y = 180 + i * 82;
      if (item.id === dc.shopItem) {
        ctx.fillStyle = 'rgba(34,211,238,0.35)';
        ctx.fillRect(60, y - 52, 520, 68);
      }
      ctx.fillStyle = item.id === dc.shopItem ? '#ffffff' : '#bae6fd';
      ctx.fillText(item.label + '  ' + item.price + text('network.dc.yen'), 320, y);
    });
    ctx.fillStyle = '#fde68a'; ctx.font = 'bold 48px sans-serif';
    ctx.fillText(text('network.dc.funds', { funds: Math.floor(dc.funds) }), 320, 448);
    terminalTexture.needsUpdate = true;
  };
  drawTerminal();
  addMesh(new THREE.BoxGeometry(0.55, 1.05, 1.15), blackSteel, -32.4, 0.53, -20.6);
  const terminalPanel = addMesh(new THREE.PlaneGeometry(1.05, 0.8),
    new THREE.MeshBasicMaterial({ map: terminalTexture }), -32.66, 1.55, -20.6);
  terminalPanel.rotation.y = -Math.PI / 2;
  terminalPanel.rotation.x = 0;
  addMesh(new THREE.BoxGeometry(0.08, 0.95, 1.2), steel, -32.6, 1.55, -20.6);
  const deliveryPad = addMesh(new THREE.CylinderGeometry(0.85, 0.85, 0.07, 28),
    new THREE.MeshStandardMaterial({
      color: 0x164e63, emissive: 0x0e7490, emissiveIntensity: 0.7
    }), -32.4, 0.04, -18.7);
  deliveryPad.castShadow = false;
  // The buy action needs a visible button of its own: the terminal screen
  // only cycles the selected item, so an invisible second target beside it
  // read as "where do I actually buy this?".
  addMesh(new THREE.BoxGeometry(0.45, 0.95, 0.45), blackSteel, -32.55, 0.48, -19.55);
  // The board that carries the button and its label stands on the pedestal.
  addMesh(new THREE.BoxGeometry(0.06, 0.8, 0.8), blackSteel, -32.807, 1.2, -19.55);
  const buyButton = addMesh(new THREE.CylinderGeometry(0.16, 0.16, 0.1, 24),
    new THREE.MeshStandardMaterial({
      color: 0x16a34a, emissive: 0x22c55e, emissiveIntensity: 0.9
    }), -32.82, 1.02, -19.55);
  buyButton.rotation.z = Math.PI / 2;
  sign(0.72, 0.3, ctx => {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f4f1e8';
    ctx.font = 'bold 150px sans-serif';
    ctx.fillText('購入', 512, 215);
  }, -32.84, 1.42, -19.55, -Math.PI / 2);
  const boxLabelCanvas = document.createElement('canvas');
  boxLabelCanvas.width = 256; boxLabelCanvas.height = 256;
  const boxLabelTexture = new THREE.CanvasTexture(boxLabelCanvas);
  boxLabelTexture.colorSpace = THREE.SRGBColorSpace;
  const drawBoxLabel = () => {
    const ctx = boxLabelCanvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#b98a56'; ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#a67c4a'; ctx.fillRect(112, 0, 32, 256);
    ctx.fillStyle = '#fff7e6'; ctx.fillRect(38, 78, 180, 100);
    ctx.fillStyle = '#5b3a1e'; ctx.textAlign = 'center';
    ctx.font = 'bold 44px sans-serif';
    const item = shopItems.find(entry => entry.id === dc.boxItem);
    ctx.fillText(item ? item.label : '', 128, 140);
    boxLabelTexture.needsUpdate = true;
  };
  const cardboard = new THREE.Group();
  cardboard.visible = false;
  group.add(cardboard);
  const cardboardMesh = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.58, 0.72),
    new THREE.MeshStandardMaterial({ map: boxLabelTexture, roughness: 0.9 }));
  cardboardMesh.castShadow = true;
  cardboard.add(cardboardMesh);
  cardboard.position.set(x - 32.4, 0.37, z - 18.7);

  // Keep the equipment and cable work areas physically separate. A regression guard catches
  // future coordinate edits that accidentally put the two workstations into each other.
  const overlaps = (a, b) =>
    a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
  const rackFootprint = { minX: -50.95, maxX: -49.0, minZ: -20.1, maxZ: -15.5 };
  const deskFootprint = { minX: -39.1, maxX: -33.9, minZ: -24.6, maxZ: -22.1 };
  const aisleFootprint = { minX: -44.4, maxX: -40.0, minZ: -25.6, maxZ: -10.4 };
  if (overlaps(rackFootprint, deskFootprint) || overlaps(rackFootprint, aisleFootprint) || overlaps(deskFootprint, aisleFootprint)) {
    throw new Error('Network lab work zones overlap');
  }

  // Collision footprints match the visible equipment, not the old smaller proxy boxes.
  colliders.push({
    minX: x + rackFootprint.minX, maxX: x + rackFootprint.maxX,
    minZ: z + rackFootprint.minZ, maxZ: z + rackFootprint.maxZ, topY: 3.8
  });
  colliders.push({
    minX: x + deskFootprint.minX, maxX: x + deskFootprint.maxX,
    minZ: z + deskFootprint.minZ, maxZ: z + deskFootprint.maxZ, topY: 0.91
  });

  // Interaction ports are positioned at the actual front face of each device.
  // Cable pool and endpoints: servers and customers only talk through a
  // switch, exactly like the real thing.
  let cableTaken = false;
  let firstEnd = null;
  const links = [];
  const cablePool = 18;
  const cableColors = [
    { name: '青', hex: 0x237eae }, { name: '赤', hex: 0xc22a3c },
    { name: '黄', hex: 0xe8b00c }, { name: '緑', hex: 0x1d9a5e }
  ];
  let cableColor = 0;
  const cableAssembly = new THREE.Group();
  group.add(cableAssembly);
  const serverEndpoints = serverUnitYs.map((y, i) => ({
    kind: 'server', index: i,
    position: new THREE.Vector3(x - 49.22, y, z - 18.8),
    dir: new THREE.Vector3(1, 0, 0),
    led: serverLeds[i],
    broken: false,
    ip: 10 + i,
    owned: () => i < dc.servers,
    label: text('network.dc.serverUnit', { n: i + 1 })
  }));
  const switchEndpoints = [
    ...switchPortZ.map((pz, i) => ({
      kind: 'switch', switchId: 0, port: i + 1,
      position: new THREE.Vector3(x - 49.22, 2.55, z + pz),
      dir: new THREE.Vector3(1, 0, 0),
      led: switchLeds[i],
      owned: () => true,
      label: text('network.dc.switchUnit', { n: 1 })
    })),
    ...switchPortZ.map((pz, i) => ({
      kind: 'switch', switchId: 1, port: i + 1,
      position: new THREE.Vector3(x - 49.22, 1.72, z + pz),
      dir: new THREE.Vector3(1, 0, 0),
      led: switchBLeds[i],
      owned: () => dc.switches >= 2,
      label: text('network.dc.switchUnit', { n: 2 })
    }))
  ];
  const customerEndpoints = customerApps.map((entry, i) => ({
    kind: 'gateway', index: i, app: entry.app,
    position: new THREE.Vector3(x - 30.2, 1.72, z - 12.6 + i * 0.75),
    dir: new THREE.Vector3(-1, 0, 0),
    led: customerLeds[i],
    owned: () => true,
    label: text('network.dc.gateway')
  }));
  const gridServerEndpoints = [];
  const gridSwitchEndpoints = [];
  gridCells.forEach((cell, cellIndex) => {
    cell.serverUnits.forEach((entry, i) => {
      gridServerEndpoints.push({
        kind: 'server', index: i, cell, cellIndex,
        position: new THREE.Vector3(x + cell.dx + 0.66, gridServerYs[i], z + cell.dz),
        dir: new THREE.Vector3(1, 0, 0),
        led: entry.led,
        broken: false,
        ip: null,
        owned: () => cell.rack && i < cell.servers,
        label: text('network.dc.gridServer', { cell: cellIndex + 1, n: i + 1 })
      });
    });
    cell.switchUnits.forEach((entry, i) => {
      for (let p = 0; p < 4; p++) {
        gridSwitchEndpoints.push({
          kind: 'switch', switchId: 'grid-' + cellIndex + '-' + i, port: p + 1,
          cell, cellIndex, unitIndex: i,
          position: new THREE.Vector3(x + cell.dx + 0.66, gridSwitchYs[i],
            z + cell.dz - 0.66 + p * 0.44),
          dir: new THREE.Vector3(1, 0, 0),
          led: entry.led,
          owned: () => cell.rack && i < cell.switches,
          label: text('network.dc.gridSwitch', { cell: cellIndex + 1, n: i + 1 })
        });
      }
    });
  });
  const allServerEndpoints = [...serverEndpoints, ...gridServerEndpoints];
  const endpoints = [...allServerEndpoints, ...switchEndpoints,
    ...gridSwitchEndpoints, ...customerEndpoints];
  const ipConflict = endpoint => endpoint.kind === 'server' && endpoint.ip !== null &&
    allServerEndpoints.some(other => other !== endpoint && other.owned() &&
      !other.broken && other.ip === endpoint.ip);
  const linkFor = endpoint => links.find(link => link.a === endpoint || link.b === endpoint);
  const connected = endpoint => !!linkFor(endpoint);
  const contractState = () => {
    const customer = currentCustomer();
    const gateway = customerEndpoints[0];
    const reachable = new Set([gateway]);
    const queue = [gateway];
    while (queue.length) {
      const current = queue.shift();
      for (const link of links) {
        const other = link.a === current ? link.b : link.b === current ? link.a : null;
        if (other && !reachable.has(other)) {
          reachable.add(other);
          queue.push(other);
        }
      }
    }
    const onlineServers = allServerEndpoints.filter(ep =>
      reachable.has(ep) && ep.owned() && !ep.broken && !ipConflict(ep));
    const switchLoads = new Map();
    for (const link of links) {
      const server = link.a.kind === 'server' ? link.a : link.b.kind === 'server' ? link.b : null;
      const sw = link.a.kind === 'switch' ? link.a : link.b.kind === 'switch' ? link.b : null;
      if (server && sw && reachable.has(server)) {
        switchLoads.set(sw.switchId, (switchLoads.get(sw.switchId) ?? 0) + 1);
      }
    }
    return {
      flowing: onlineServers.length >= customer.req,
      congested: [...switchLoads.values()].some(load => load > 2),
      online: onlineServers.length
    };
  };
  const refreshCoil = () => {
    cableCoil.visible = !cableTaken && links.length < cablePool;
  };
  const connect = (a, b) => {
    setHeldNetworkCableAnchor(localPlayer, null);
    const start = a.position.clone().addScaledVector(a.dir, 0.16);
    const end = b.position.clone().addScaledVector(b.dir, 0.16);
    const distance = start.distanceTo(end);
    const middle = start.clone().add(end).multiplyScalar(0.5);
    middle.y = Math.max(0.35, Math.min(start.y, end.y) - 0.2 - distance * 0.05);
    const curve = new THREE.CatmullRomCurve3([
      start,
      start.clone().addScaledVector(a.dir, 0.35).setY(middle.y + 0.25),
      middle,
      end.clone().addScaledVector(b.dir, 0.35).setY(middle.y + 0.25),
      end
    ]);
    const visuals = [];
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 0.035, 8, false),
      new THREE.MeshStandardMaterial({ color: cableColors[cableColor].hex, roughness: 0.58 }));
    cableAssembly.add(tube);
    visuals.push(tube);
    const connectorMat = new THREE.MeshStandardMaterial({ color: 0xd6d8d3, metalness: 0.18, roughness: 0.38 });
    for (const [point, dir] of [[start, a.dir], [end, b.dir]]) {
      const plug = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.13), connectorMat);
      plug.position.copy(point).addScaledVector(dir, 0.06);
      cableAssembly.add(plug);
      visuals.push(plug);
    }
    // Packet balls: coloured by the customer whose traffic this link carries.
    const pulseColor = currentCustomer().color;
    const pulseMat = new THREE.MeshBasicMaterial({ color: pulseColor });
    const pulseCount = Math.max(3, Math.min(9, Math.round(distance * 0.7)));
    for (let i = 0; i < pulseCount; i++) {
      const pulse = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), pulseMat);
      pulse.userData.progress = i / pulseCount;
      cableAssembly.add(pulse);
      visuals.push(pulse);
    }
    links.push({ a, b, curve, visuals });
    cableTaken = false;
    firstEnd = null;
    releaseNetworkCable(localPlayer);
    refreshCoil();
    const state = contractState();
    dc.flowing = state.flowing;
    dc.congested = state.congested;
    setStatus(state.flowing
      ? text('network.dc.flowing', { app: currentCustomer().app })
      : text('network.status.link', { a: a.label, b: b.label }));
  };
  const disconnectLink = link => {
    for (const visual of link.visuals) {
      cableAssembly.remove(visual);
      visual.geometry?.dispose();
      if (Array.isArray(visual.material)) visual.material.forEach(mat => mat.dispose());
      else visual.material?.dispose();
    }
    links.splice(links.indexOf(link), 1);
    refreshCoil();
    const state = contractState();
    dc.flowing = state.flowing;
    dc.congested = state.congested;
    setStatus(text('network.status.unplugged'));
  };
  const validPair = (a, b) => {
    const kinds = [a.kind, b.kind].sort().join('-');
    return kinds === 'server-switch' || kinds === 'gateway-switch' || kinds === 'switch-switch';
  };
  const registerPort = (id, endpoint, portName) => {
    exhibit(id, () => {
      const existing = linkFor(endpoint);
      return {
        target: {
          x: endpoint.position.x + endpoint.dir.x * 1.25,
          z: endpoint.position.z
        },
        reach: 1.65,
        name: existing
          ? text('network.status.link', { a: existing.a.label, b: existing.b.label })
          : endpoint.kind === 'server' && endpoint.owned()
            ? endpoint.label + ' 192.168.1.' + endpoint.ip +
              (ipConflict(endpoint) ? ' ' + text('network.dc.ipConflict') : '')
            : !endpoint.owned() ? text('network.dc.notInstalled', { device: endpoint.label })
              : endpoint.broken ? text('network.dc.broken', { device: endpoint.label })
                : portName,
        verb: dc.mode === 'ip' && endpoint.kind === 'server' && endpoint.owned()
          ? text('network.dc.ipChange')
          : !endpoint.owned() ? text('network.dc.buyHint')
          : endpoint.broken ? text('network.dc.repair')
            : existing ? text('network.port.unplug') : text('network.port.connect'),
        run: () => {
          if (dc.mode === 'ip' && endpoint.kind === 'server' && endpoint.owned()) {
            endpoint.ip = endpoint.ip >= 29 ? 10 : endpoint.ip + 1;
            setStatus(ipConflict(endpoint)
              ? text('network.dc.ipConflictStatus', { ip: endpoint.ip })
              : text('network.dc.ipSet', { device: endpoint.label, ip: endpoint.ip }));
            return;
          }
          if (!endpoint.owned()) {
            setStatus(text('network.dc.notInstalled', { device: endpoint.label }));
            return;
          }
          if (endpoint.kind === 'server' && endpoint.owned() && ipConflict(endpoint)) {
        endpoint.led.color.setHex(0x8a6a2a);
        endpoint.led.emissive.setHex(0xffb52e);
        endpoint.led.emissiveIntensity = 0.7 + Math.sin(elapsed * 6) * 0.4;
      } else if (endpoint.broken) {
            if (dc.funds < 40) {
              setStatus(text('network.dc.noFunds'));
              return;
            }
            dc.funds -= 40;
            endpoint.broken = false;
            setStatus(text('network.dc.repaired', { device: endpoint.label }));
            return;
          }
          if (existing) {
            disconnectLink(existing);
            return;
          }
          if (!cableTaken) {
            setStatus(text('network.status.takeCable'));
            return;
          }
          if (!firstEnd) {
            firstEnd = endpoint;
            setHeldNetworkCableAnchor(localPlayer, endpoint.position);
            setStatus(text('network.status.firstEnd', { device: endpoint.label }));
            return;
          }
          if (!validPair(firstEnd, endpoint)) {
            firstEnd = endpoint;
            setHeldNetworkCableAnchor(localPlayer, endpoint.position);
            setStatus(text('network.status.chooseOther'));
            return;
          }
          connect(firstEnd, endpoint);
        }
      };
    });
  };
  serverEndpoints.forEach((endpoint, i) => {
    registerPort(i === 0 ? 'ai-network-server-port' : 'ai-network-server-' + (i + 1), endpoint,
      text('network.dc.serverPort', { n: i + 1 }));
  });
  switchEndpoints.forEach(endpoint => {
    registerPort(endpoint.switchId === 0 ? 'ai-network-switch-port-' + endpoint.port
      : 'ai-network-switch2-port-' + endpoint.port,
      endpoint, text('network.dc.switchPort', { n: endpoint.switchId + 1, port: endpoint.port }));
  });
  customerEndpoints.forEach((endpoint, i) => {
    registerPort('ai-network-gateway', endpoint, text('network.dc.gatewayPort'));
  });
  gridServerEndpoints.forEach(endpoint => {
    registerPort('ai-network-grid-' + endpoint.cellIndex + '-server-' + (endpoint.index + 1),
      endpoint, endpoint.label);
  });
  gridSwitchEndpoints.forEach(endpoint => {
    registerPort('ai-network-grid-' + endpoint.cellIndex + '-switch-' +
      (endpoint.unitIndex + 1) + '-port-' + endpoint.port,
      endpoint, text('network.dc.switchPort', { n: endpoint.unitIndex + 1, port: endpoint.port }));
  });
  exhibit('ai-network-cable', () => ({
    target: { x: x - 36.5, z: z - 20.85 },
    reach: 1.85,
    name: text('network.cable.nameCount',
      { count: cablePool - links.length - (cableTaken ? 1 : 0) }),
    verb: cableTaken ? text('network.cable.putBack') : text('network.cable.pick'),
    run: () => {
      if (cableTaken) {
        cableTaken = false;
        firstEnd = null;
        setHeldNetworkCableAnchor(localPlayer, null);
        releaseNetworkCable(localPlayer);
        refreshCoil();
        setStatus(text('network.status.ready'));
      } else if (links.length >= cablePool) {
        setStatus(text('network.dc.noCables'));
      } else {
        if (dc.boxCarried) {
          dc.boxCarried = false;
          cardboard.position.y = 0.37;
          localPlayer?.handItems?.release?.('network-box');
        }
        if (localPlayer?.handItems?.claim && !localPlayer.handItems.claim(NETWORK_CABLE_ITEM_ID)) {
          setStatus(text('network.status.handBusy'));
          return;
        }
        cableTaken = true;
        refreshCoil();
        if (localPlayer?.playEmote) {
          localPlayer.playEmote(NETWORK_CABLE_EMOTE_ID, createNetworkCableHoldingAction(localPlayer), {});
          setHeldNetworkCableVisible(localPlayer, true);
        }
        setStatus(text('network.status.cableTaken'));
      }
    }
  }));
  const placementModes = [
    { id: 'none', label: text('network.dc.modeNone') },
    { id: 'ip', label: text('network.dc.modeIp') },
    { id: 'remove', label: text('network.dc.modeRemove') }
  ];
  exhibit('ai-network-terminal', () => ({
    target: { x: x - 33.1, z: z - 20.6 }, reach: 1.9,
    name: text('network.dc.terminalTitle'),
    verb: text('network.dc.terminalSelect',
      { item: shopItems.find(item => item.id === dc.shopItem).label }),
    run: () => {
      const index = shopItems.findIndex(item => item.id === dc.shopItem);
      dc.shopItem = shopItems[(index + 1) % shopItems.length].id;
      drawTerminal();
      const item = shopItems.find(entry => entry.id === dc.shopItem);
      setStatus(text('network.dc.terminalSelected',
        { item: item.label, price: item.price }));
    }
  }));
  exhibit('ai-network-buy', () => {
    const item = shopItems.find(entry => entry.id === dc.shopItem);
    return {
      target: { x: x - 33.1, z: z - 19.55 }, reach: 1.9,
      name: text('network.dc.buyName'),
      verb: text('network.dc.buyVerb', { item: item.label, price: item.price }),
      run: () => {
        if (dc.boxItem) {
          setStatus(text('network.dc.boxWaiting'));
        } else if (dc.funds < item.price) {
          setStatus(text('network.dc.noFunds'));
        } else {
          dc.funds -= item.price;
          dc.boxItem = item.id;
          dc.boxCarried = false;
          cardboard.position.set(x - 32.4, 0.37, z - 18.7);
          cardboard.rotation.y = 0;
          cardboard.visible = true;
          drawBoxLabel();
          drawTerminal();
          setStatus(text('network.dc.boughtBox', { item: item.label }));
        }
      }
    };
  });
  exhibit('ai-network-box', () => ({
    // No prompt for an empty delivery pad, and while carried the box sits
    // right in front of the player, so a put-down prompt would always win
    // the nearest-target race against the grid cell being installed into.
    available: () => Boolean(dc.boxItem) && !dc.boxCarried,
    target: { x: cardboard.position.x, z: cardboard.position.z }, reach: 1.9,
    name: dc.boxItem
      ? text('network.dc.boxName',
        { item: shopItems.find(item => item.id === dc.boxItem).label })
      : text('network.dc.boxEmpty'),
    verb: dc.boxCarried ? text('network.dc.boxPutDown') : text('network.dc.boxPickUp'),
    run: () => {
      if (!dc.boxItem) {
        setStatus(text('network.dc.boxHint'));
      } else if (dc.boxCarried) {
        dc.boxCarried = false;
        cardboard.position.y = 0.37;
        localPlayer?.handItems?.release?.('network-box');
        setStatus(text('network.dc.boxPutDownStatus'));
      } else if (localPlayer?.handItems?.claim &&
        !localPlayer.handItems.claim('network-box')) {
        setStatus(text('network.status.handBusy'));
      } else {
        dc.boxCarried = true;
        setStatus(text('network.dc.boxCarriedStatus'));
      }
    }
  }));
  exhibit('ai-network-mode', () => ({
    target: { x: x - 34.2, z: z - 20.85 }, reach: 1.8,
    name: text('network.dc.modeName'),
    verb: text('network.dc.modeVerb',
      { mode: placementModes.find(mode => mode.id === dc.mode).label }),
    run: () => {
      const index = placementModes.findIndex(mode => mode.id === dc.mode);
      dc.mode = placementModes[(index + 1) % placementModes.length].id;
      setStatus(text('network.dc.modeSet',
        { mode: placementModes.find(mode => mode.id === dc.mode).label }));
    }
  }));
  const removeUnitLinks = endpoint => {
    for (const link of [...links]) {
      if (link.a === endpoint || link.b === endpoint) disconnectLink(link);
    }
  };
  gridCells.forEach((cell, cellIndex) => {
    exhibit('ai-network-grid-' + cellIndex, () => ({
      target: { x: x + cell.dx + 1.85, z: z + cell.dz },
      reach: 1.9,
      name: text('network.dc.cellName', {
        cell: cellIndex + 1,
        state: cell.rack
          ? text('network.dc.cellState', { servers: cell.servers, switches: cell.switches })
          : text('network.dc.cellEmpty')
      }),
      verb: dc.boxCarried
        ? text('network.dc.cellInstall',
          { item: shopItems.find(item => item.id === dc.boxItem)?.label ?? '' })
        : text('network.dc.cellVerb',
          { mode: placementModes.find(mode => mode.id === dc.mode).label }),
      run: () => {
        if (dc.boxCarried && dc.boxItem) {
          const item = dc.boxItem;
          const finishInstall = status => {
            dc.boxItem = null;
            dc.boxCarried = false;
            cardboard.visible = false;
            localPlayer?.handItems?.release?.('network-box');
            refreshCell(cell);
            drawTerminal();
            setStatus(status);
          };
          if (item === 'rack') {
            if (cell.rack) {
              setStatus(text('network.dc.cellOccupied'));
            } else {
              cell.rack = true;
              finishInstall(text('network.dc.rackPlaced', { cell: cellIndex + 1 }));
            }
          } else if (!cell.rack) {
            setStatus(text('network.dc.needRack'));
          } else if (item === 'server') {
            if (cell.servers >= 4) {
              setStatus(text('network.dc.cellFull'));
            } else {
              cell.servers++;
              const endpoint = gridServerEndpoints.find(ep =>
                ep.cell === cell && ep.index === cell.servers - 1);
              endpoint.ip = dc.nextIp++;
              endpoint.broken = false;
              finishInstall(text('network.dc.serverPlaced',
                { cell: cellIndex + 1, ip: endpoint.ip }));
            }
          } else if (cell.switches >= 2) {
            setStatus(text('network.dc.cellFull'));
          } else {
            cell.switches++;
            finishInstall(text('network.dc.switchPlaced', { cell: cellIndex + 1 }));
          }
          return;
        }
        if (dc.mode === 'remove') {
          if (cell.servers > 0) {
            const endpoint = gridServerEndpoints.find(ep =>
              ep.cell === cell && ep.index === cell.servers - 1);
            removeUnitLinks(endpoint);
            cell.servers--;
            dc.funds += 75;
            setStatus(text('network.dc.removed', { funds: Math.floor(dc.funds) }));
          } else if (cell.switches > 0) {
            gridSwitchEndpoints
              .filter(ep => ep.cell === cell && ep.unitIndex === cell.switches - 1)
              .forEach(removeUnitLinks);
            cell.switches--;
            dc.funds += 100;
            setStatus(text('network.dc.removed', { funds: Math.floor(dc.funds) }));
          } else if (cell.rack) {
            cell.rack = false;
            dc.funds += 50;
            setStatus(text('network.dc.removed', { funds: Math.floor(dc.funds) }));
          }
          refreshCell(cell);
          drawTerminal();
        } else {
          setStatus(text('network.dc.cellHint'));
        }
      }
    }));
  });

  exhibit('ai-network-cable-color', () => ({
    target: { x: x - 36.5, z: z - 25.6 }, reach: 1.8,
    name: text('network.cableColor.name'),
    verb: text('network.cableColor.verb', { color: cableColors[cableColor].name }),
    run: () => {
      cableColor = (cableColor + 1) % cableColors.length;
      coilMat.color.setHex(cableColors[cableColor].hex);
      setStatus(text('network.status.cableColor', { color: cableColors[cableColor].name }));
    }
  }));
  nameplate?.(-30.18, 1.35, -15.2, -Math.PI / 2, 'Muse 改装');

  let elapsed = 0;
  let contractTick = 0;
  let failureTimer = 55;
  hooks.on('frame', dt => {
    // A held cable must keep following the avatar even while its room is hidden.
    if (cableTaken && firstEnd) updateHeldNetworkCable(localPlayer);
    // A carried cardboard box follows the avatar the same way; without this
    // it stayed on the delivery pad while the install state travelled.
    if (dc.boxCarried && localPlayer?.group) {
      const yaw = localPlayer.group.rotation.y;
      cardboard.position.set(
        localPlayer.group.position.x + Math.sin(yaw) * 0.62,
        0.92,
        localPlayer.group.position.z + Math.cos(yaw) * 0.62);
      cardboard.rotation.y = yaw;
    }
    if (!group.visible) return;
    elapsed += dt;
    for (const endpoint of endpoints) {
      const active = connected(endpoint) && endpoint.owned() && !endpoint.broken;
      const selected = cableTaken && firstEnd === endpoint;
      if (endpoint.broken) {
        endpoint.led.color.setHex(0x7a2430);
        endpoint.led.emissive.setHex(0xff2a3c);
        endpoint.led.emissiveIntensity = 0.7 + Math.sin(elapsed * 7) * 0.5;
      } else {
        endpoint.led.color.setHex(active ? 0x48a77d : selected ? 0xc99c54 : 0x34443e);
        endpoint.led.emissive.setHex(active ? 0x37d38a : selected ? 0xb88436 : 0x06110e);
        endpoint.led.emissiveIntensity = active ? 0.9 + Math.sin(elapsed * 4.5) * 0.18 : selected ? 0.8 : 0.16;
      }
    }
    // Packet balls flow faster on links that carry the current contract.
    const flow = elapsed * (dc.flowing ? 0.55 : 0.16) * (dc.congested ? 0.55 : 1);
    for (const link of links) {
      for (const pulse of link.visuals.filter(mesh => mesh.userData.progress !== undefined)) {
        pulse.position.copy(link.curve.getPointAt((pulse.userData.progress + flow) % 1));
      }
    }
    // Contract economy: pay while flowing, bonus on completion, then a
    // bigger customer arrives.
    contractTick += dt;
    if (contractTick >= 0.5) {
      const step = contractTick;
      contractTick = 0;
      const state = contractState();
      dc.flowing = state.flowing;
      dc.congested = state.congested;
      if (state.flowing) {
        const customer = currentCustomer();
        dc.funds += customer.rate * (state.congested ? 0.55 : 1) * step;
        dc.progress += step;
        if (dc.progress >= customer.duration) {
          dc.funds += customer.bonus;
          dc.xp += customer.req * 10;
          dc.progress = 0;
          dc.customer++;
          setStatus(text('network.dc.contractDone',
            { app: customer.app, bonus: customer.bonus, next: currentCustomer().app }));
        } else {
          refreshStatus();
        }
      }
    }
    // Hardware ages: occasionally a working server breaks and needs repair.
    failureTimer -= dt;
    if (failureTimer <= 0) {
      failureTimer = 50 + Math.random() * 30;
      const working = allServerEndpoints.filter(ep => ep.owned() && !ep.broken && connected(ep));
      if (working.length > 1) {
        const victim = working[Math.floor(Math.random() * working.length)];
        victim.broken = true;
        setStatus(text('network.dc.broke', { device: victim.label }));
      }
    }
    statusScreen.position.y = 2.46 + Math.sin(elapsed * 0.7) * 0.008;
  }, { active: () => group.visible || cableTaken || Boolean(dc.boxCarried) });
}
