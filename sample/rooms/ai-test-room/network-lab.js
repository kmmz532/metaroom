import * as THREE from 'three';
import { surface, surfaceUV } from '../surfaces.js';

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
  box(-52, 2, -18, 0.3, 4, 18, wall);
  box(-41, 2, -27, 22, 4, 0.3, wall);
  box(-41, 2, -9, 22, 4, 0.3, wall);
  box(-30, 2, -23.4, 0.3, 4, 7.2, wall);
  box(-30, 2, -12.6, 0.3, 4, 7.2, wall);
  box(-41, 3.98, -18, 21.8, 0.12, 17.8, ceiling);

  // Open portal entrance: only slim side jambs and a light canopy frame the passage.
  const entranceSteel = finish(0x66747a, 'steel', { metalness: 0.26, roughness: 0.54 });
  const entranceDark = finish(0x34434a, 'steel', { metalness: 0.16, roughness: 0.68 });
  for (const dz of [-19.82, -16.18]) {
    box(-29.82, 1.94, dz, 0.14, 3.88, 0.14, entranceSteel);
    box(-29.72, 1.96, dz, 0.025, 3.45, 0.025, brass);
  }
  box(-29.82, 3.86, -18, 0.14, 0.16, 3.82, entranceSteel);

  // There are deliberately no door leaves or glass across the opening.
  // The 3.6 m structural opening remains visually and physically unobstructed.
  // Slim canopy: enough to identify the entrance, without a heavy gate-like fascia.
  box(-28.68, 3.58, -18, 1.78, 0.13, 4.34, entranceDark);
  box(-28.68, 3.50, -18, 1.55, 0.035, 4.12, deskWood);
  box(-27.78, 3.28, -18, 0.12, 0.48, 4.32, entranceSteel);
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
          [0.3, 0.78, '#f2d58a', 'NAS'], [0.52, 0.5, '#f472b6', 'ROUTER'],
          [0.74, 0.28, '#a78bfa', 'WIFI'], [0.74, 0.74, '#9ce3bc', 'PC'],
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
    const ctx = canvas.getContext('2d');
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

  const missions = { connect: false, speed: false, packet: 0, firewall: 0 };
  // Main status and instruction board above the cable station.
  const statusCanvas = document.createElement('canvas');
  statusCanvas.width = 1536;
  statusCanvas.height = 512;
  const statusCtx = statusCanvas.getContext('2d');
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
    statusCtx.fillText('→', 670, 360);
    statusCtx.fillStyle = '#a9c4c0';
    statusCtx.fillText('SWITCH', 850, 360);
    // A little traffic graph: lively bars while a link is up, flat otherwise.
    const linked = statusMessage.includes('LINK') || statusMessage.includes('Mbps');
    for (let i = 0; i < 24; i++) {
      const height = linked ? 24 + ((i * 37 + statusMessage.length * 13) % 70) : 6;
      statusCtx.fillStyle = linked ? '#37d38a' : '#3d525c';
      statusCtx.fillRect(1120 + i * 15, 400 - height, 9, height);
    }
    statusCtx.fillStyle = '#8fb8b2';
    statusCtx.font = 'bold 38px sans-serif';
    statusCtx.textAlign = 'left';
    const mark = done => done ? '✓' : '□';
    statusCtx.fillText(
      mark(missions.connect) + ' 接続  ' + mark(missions.speed) + ' 900Mbps  ' +
      mark(missions.packet >= 3) + ' 配達' + Math.min(missions.packet, 3) + '/3  ' +
      mark(missions.firewall >= 5) + ' FW' + Math.min(missions.firewall, 5) + '/5',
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
  rackBox(-47.35, 1.18, -18.8, 1.12, 0.68, 1.9, serverMat);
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

  // NAS under the switch and a router above the server, so the rack holds a
  // small home-lab topology instead of two lonely boxes.
  rackBox(-47.35, 1.18, -16.8, 1.12, 0.68, 1.9, serverMat);
  rackBox(-46.77, 1.18, -16.8, 0.045, 0.48, 1.72, blackSteel);
  rackBox(-46.72, 1.18, -16.8, 0.06, 0.18, 0.25, socket);
  const nasLed = new THREE.MeshStandardMaterial({
    color: 0x34443e, emissive: 0x06110e, emissiveIntensity: 0.18
  });
  rackMesh(new THREE.SphereGeometry(0.055, 10, 8), nasLed, -46.64, 1.35, -16.48);
  for (const dz of [-17.35, -17.05]) rackBox(-46.74, 1.18, dz, 0.025, 0.34, 0.2, steel);
  rackBox(-47.35, 2.55, -18.8, 1.12, 0.56, 1.9, switchMat);
  rackBox(-46.77, 2.55, -18.8, 0.045, 0.4, 1.72, blackSteel);
  rackBox(-46.72, 2.55, -18.8, 0.06, 0.18, 0.25, socket);
  const routerLed = new THREE.MeshStandardMaterial({
    color: 0x34443e, emissive: 0x06110e, emissiveIntensity: 0.18
  });
  rackMesh(new THREE.SphereGeometry(0.055, 10, 8), routerLed, -46.64, 2.68, -18.48);
  for (const dz of [-19.45, -18.15]) {
    const antenna = rackMesh(new THREE.CylinderGeometry(0.018, 0.026, 0.62, 8),
      blackSteel, -47.1, 3.12, dz);
    antenna.rotation.z = dz < -19 ? 0.22 : -0.22;
    rackMesh(new THREE.SphereGeometry(0.035, 8, 6), brass, -47.1 + (dz < -19 ? -0.07 : 0.07), 3.44, dz);
  }
  rackPlate(1.6, 0.36, 'NAS', 'ETH0', -46.70, 1.72, -16.8);
  rackPlate(1.8, 0.36, 'ルーター', 'WAN', -46.70, 3.02, -18.8);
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
  // Three cables, three devices: the job is finished only when the server,
  // NAS and router are all linked through the switch.
  let cableTaken = false;
  let firstEnd = null;
  const links = [];
  const cableColors = [
    { name: '青', hex: 0x237eae }, { name: '赤', hex: 0xc22a3c },
    { name: '黄', hex: 0xe8b00c }, { name: '緑', hex: 0x1d9a5e }
  ];
  let cableColor = 0;
  const cableAssembly = new THREE.Group();
  group.add(cableAssembly);
  const serverEndpoint = {
    kind: 'server',
    position: new THREE.Vector3(x - 49.22, 1.18, z - 18.8),
    led: serverLed,
    label: text('network.server.name')
  };
  const switchEndpoints = switchPortZ.map((pz, i) => ({
    kind: 'switch',
    port: i + 1,
    position: new THREE.Vector3(x - 49.22, 2.55, z + pz),
    led: switchLeds[i],
    label: text('network.switch.name')
  }));
  const nasEndpoint = {
    kind: 'nas',
    position: new THREE.Vector3(x - 49.22, 1.18, z - 16.8),
    led: nasLed,
    label: text('network.nas.name')
  };
  const routerEndpoint = {
    kind: 'router',
    position: new THREE.Vector3(x - 49.22, 2.55, z - 18.8),
    led: routerLed,
    label: text('network.router.name')
  };
  const endpoints = [serverEndpoint, nasEndpoint, routerEndpoint, ...switchEndpoints];
  const deviceEndpoints = [serverEndpoint, nasEndpoint, routerEndpoint];
  const linkFor = endpoint => links.find(link => link.a === endpoint || link.b === endpoint);
  const connected = endpoint => !!linkFor(endpoint);
  const devicesOnline = () => deviceEndpoints.filter(connected).length;
  const refreshCoil = () => {
    cableCoil.visible = !cableTaken && links.length < deviceEndpoints.length;
  };
  const connect = (a, b) => {
    setHeldNetworkCableAnchor(localPlayer, null);
    const start = a.position.clone().add(new THREE.Vector3(0.16, 0, 0));
    const end = b.position.clone().add(new THREE.Vector3(0.16, 0, 0));
    const middle = start.clone().add(end).multiplyScalar(0.5);
    // Each cable sags a little differently so parallel runs stay readable.
    middle.y = Math.min(start.y, end.y) - 0.22 - links.length * 0.09;
    const curve = new THREE.CatmullRomCurve3([
      start,
      new THREE.Vector3(start.x + 0.12, middle.y, start.z),
      middle,
      new THREE.Vector3(end.x + 0.12, middle.y, end.z),
      end
    ]);
    const visuals = [];
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.035, 8, false),
      new THREE.MeshStandardMaterial({ color: cableColors[cableColor].hex, roughness: 0.58 }));
    cableAssembly.add(tube);
    visuals.push(tube);
    const connectorMat = new THREE.MeshStandardMaterial({ color: 0xd6d8d3, metalness: 0.18, roughness: 0.38 });
    for (const point of [start, end]) {
      const plug = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.13), connectorMat);
      plug.position.copy(point);
      plug.position.x += 0.08;
      cableAssembly.add(plug);
      visuals.push(plug);
    }
    const pulseMat = new THREE.MeshBasicMaterial({ color: 0x9ce3bc });
    for (let i = 0; i < 3; i++) {
      const pulse = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), pulseMat);
      pulse.userData.progress = i / 3;
      cableAssembly.add(pulse);
      visuals.push(pulse);
    }
    links.push({ a, b, curve, visuals });
    cableTaken = false;
    firstEnd = null;
    releaseNetworkCable(localPlayer);
    refreshCoil();
    const online = devicesOnline();
    missions.connect = online === deviceEndpoints.length;
    if (missions.connect) {
      setStatus(text('network.status.complete'));
    } else {
      setStatus(text('network.status.linkProgress',
        { a: a.label, b: b.label, count: online, total: deviceEndpoints.length }));
    }
  };
  const disconnectLink = link => {
    for (const visual of link.visuals) {
      cableAssembly.remove(visual);
      visual.geometry?.dispose();
      if (Array.isArray(visual.material)) visual.material.forEach(mat => mat.dispose());
      else visual.material?.dispose();
    }
    links.splice(links.indexOf(link), 1);
    missions.connect = devicesOnline() === deviceEndpoints.length;
    refreshCoil();
    setStatus(text('network.status.unpluggedCount',
      { count: devicesOnline(), total: deviceEndpoints.length }));
  };
  const registerPort = (id, endpoint, portName) => {
    exhibit(id, () => {
      const existing = linkFor(endpoint);
      return {
        target: { x: endpoint.position.x + 1.25, z: endpoint.position.z },
        reach: 1.65,
        name: existing
          ? text('network.status.link', { a: existing.a.label, b: existing.b.label })
          : portName,
        verb: existing ? text('network.port.unplug') : text('network.port.connect'),
        run: () => {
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
          if (firstEnd === endpoint ||
              (firstEnd.kind === 'switch') === (endpoint.kind === 'switch')) {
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
  registerPort('ai-network-server-port', serverEndpoint, text('network.server.port'));
  registerPort('ai-network-nas-port', nasEndpoint, text('network.nas.port'));
  registerPort('ai-network-router-port', routerEndpoint, text('network.router.port'));
  switchEndpoints.forEach((endpoint, i) => {
    registerPort('ai-network-switch-port-' + (i + 1), endpoint,
      text('network.switch.port', { port: i + 1 }));
  });
  exhibit('ai-network-cable', () => ({
    target: { x: x - 36.5, z: z - 20.85 },
    reach: 1.85,
    name: text('network.cable.nameCount',
      { count: deviceEndpoints.length - links.length - (cableTaken ? 1 : 0) }),
    verb: cableTaken ? text('network.cable.putBack')
      : links.length >= deviceEndpoints.length ? text('network.cable.unplug')
        : text('network.cable.pick'),
    run: () => {
      if (cableTaken) {
        cableTaken = false;
        firstEnd = null;
        setHeldNetworkCableAnchor(localPlayer, null);
        releaseNetworkCable(localPlayer);
        refreshCoil();
        setStatus(text('network.status.ready'));
      } else if (links.length >= deviceEndpoints.length) {
        disconnectLink(links[links.length - 1]);
      } else {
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

  exhibit('ai-network-cable-color', () => ({
    target: { x: x - 38.8, z: z - 20.85 }, reach: 1.8,
    name: text('network.cableColor.name'),
    verb: text('network.cableColor.verb', { color: cableColors[cableColor].name }),
    run: () => {
      cableColor = (cableColor + 1) % cableColors.length;
      coilMat.color.setHex(cableColors[cableColor].hex);
      setStatus(text('network.status.cableColor', { color: cableColors[cableColor].name }));
    }
  }));
  let speedTest = 0;
  exhibit('ai-network-ping', () => ({
    target: { x: x - 34.2, z: z - 20.85 }, reach: 1.8,
    name: text('network.ping.name'),
    verb: links.length ? text('network.ping.verb') : text('network.ping.noLink'),
    run: () => {
      if (!links.length) {
        setStatus(text('network.status.pingNoLink'));
        return;
      }
      speedTest = 2.2;
      setStatus(text('network.status.pingRunning'));
    }
  }));
  // Packet delivery: an orb of light runs along the mural nodes; deliver it
  // when it reaches the highlighted destination.
  const packetNodes = [
    { label: 'SERVER', dx: -45.6, color: 0x7dd3fc },
    { label: 'SWITCH', dx: -43.1, color: 0x5eead4 },
    { label: 'ROUTER', dx: -40.6, color: 0xf472b6 },
    { label: 'CLOUD', dx: -38.1, color: 0xffd166 }
  ];
  for (const node of packetNodes) {
    const orb = addMesh(new THREE.SphereGeometry(0.14, 14, 10),
      new THREE.MeshStandardMaterial({
        color: node.color, emissive: node.color, emissiveIntensity: 0.7, roughness: 0.3
      }), node.dx, 1.55, -9.55);
    orb.castShadow = false;
  }
  box(-41.85, 1.55, -9.62, 8.2, 0.035, 0.035, brass);
  const packetOrb = addMesh(new THREE.SphereGeometry(0.11, 14, 10),
    new THREE.MeshBasicMaterial({ color: 0xffffff }), -45.6, 1.55, -9.45);
  packetOrb.castShadow = false;
  const packetGlow = addMesh(new THREE.SphereGeometry(0.2, 14, 10),
    new THREE.MeshBasicMaterial({
      color: 0x9ce3bc, transparent: true, opacity: 0.35,
      blending: THREE.AdditiveBlending, depthWrite: false
    }), -45.6, 1.55, -9.45);
  packetGlow.castShadow = false;
  const targetRing = addMesh(new THREE.TorusGeometry(0.26, 0.025, 8, 40),
    new THREE.MeshBasicMaterial({ color: 0xffd166 }), -43.1, 1.55, -9.5);
  targetRing.castShadow = false;
  let packetTarget = 1;
  let packetScore = 0;
  let packetStreak = 0;
  exhibit('ai-network-packet', () => ({
    target: { x: x - 41.85, z: z - 11.1 }, reach: 2.0,
    name: text('network.packet.name', { score: packetScore }),
    verb: text('network.packet.verb', { node: packetNodes[packetTarget].label }),
    run: () => {
      const nearest = packetNodes.reduce((best, node, i) =>
        Math.abs(packetOrb.position.x - (x + node.dx)) <
        Math.abs(packetOrb.position.x - (x + packetNodes[best].dx)) ? i : best, 0);
      if (nearest === packetTarget) {
        packetScore++;
        packetStreak++;
        missions.packet = packetScore;
        let next = Math.floor(Math.random() * packetNodes.length);
        if (next === packetTarget) next = (next + 1) % packetNodes.length;
        packetTarget = next;
        setStatus(text('network.status.packetHit',
          { score: packetScore, streak: packetStreak }));
      } else {
        packetStreak = 0;
        setStatus(text('network.status.packetMiss',
          { node: packetNodes[packetTarget].label }));
      }
    }
  }));
  // Wifi rings ripple out of the router antennas.
  const wifiRings = [];
  for (let i = 0; i < 3; i++) {
    const ring = addMesh(new THREE.TorusGeometry(0.3, 0.016, 6, 40),
      new THREE.MeshBasicMaterial({
        color: 0x7dd3fc, transparent: true, opacity: 0.5, depthWrite: false
      }), -49.6, 3.5, -18.8);
    ring.rotation.x = Math.PI / 2;
    ring.castShadow = false;
    wifiRings.push(ring);
  }
  // Firewall gate across the aisle: red packets must be blocked at the
  // barrier, green ones let through.
  for (const dx of [-44.1, -40.5]) {
    box(dx, 1.5, -13.2, 0.18, 3.0, 0.18, blackSteel);
    box(dx, 3.06, -13.2, 0.3, 0.12, 0.3, brass);
  }
  box(-42.3, 3.0, -13.2, 3.8, 0.14, 0.14, blackSteel);
  const firewallBarrier = addMesh(new THREE.PlaneGeometry(3.6, 2.7),
    new THREE.MeshBasicMaterial({
      color: 0xf472b6, transparent: true, opacity: 0.13,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
    }), -42.3, 1.55, -13.2);
  firewallBarrier.castShadow = false;
  const firewallSign = sign(2.2, 0.42, ctx => {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd7e8';
    ctx.font = 'bold 64px sans-serif';
    ctx.fillText('FIREWALL', 512, 196);
  }, -42.3, 3.35, -13.2);
  firewallSign.castShadow = false;
  const firewallOrbs = [];
  for (let i = 0; i < 6; i++) {
    const orb = addMesh(new THREE.SphereGeometry(0.13, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0x9ce3bc }), -42.3, 1.55, -10);
    orb.castShadow = false;
    firewallOrbs.push({ mesh: orb, z: -10 - i * 2.3, speed: 1.15, hostile: false, lane: 0 });
  }
  const respawnOrb = orb => {
    orb.z = -24.5 - Math.random() * 2;
    orb.hostile = Math.random() < 0.45;
    orb.lane = (Math.random() - 0.5) * 2.4;
    orb.speed = 1.05 + Math.min(missions.firewall, 10) * 0.07 + Math.random() * 0.25;
    orb.mesh.material.color.setHex(orb.hostile ? 0xff4d5e : 0x9ce3bc);
  };
  firewallOrbs.forEach((orb, i) => {
    respawnOrb(orb);
    orb.z = -10.5 - i * 2.4;
  });
  let firewallScore = 0;
  let firewallBreaches = 0;
  exhibit('ai-network-firewall', () => ({
    target: { x: x - 40.2, z: z - 13.2 }, reach: 2.0,
    name: text('network.firewall.name', { score: firewallScore }),
    verb: text('network.firewall.verb'),
    run: () => {
      const atGate = firewallOrbs
        .filter(orb => Math.abs(orb.z + 13.2) < 0.85)
        .sort((a, b) => Math.abs(a.z + 13.2) - Math.abs(b.z + 13.2))[0];
      if (!atGate) {
        setStatus(text('network.status.firewallWait'));
        return;
      }
      if (atGate.hostile) {
        firewallScore++;
        missions.firewall = firewallScore;
        setStatus(text('network.status.firewallBlocked', { score: firewallScore }));
      } else {
        setStatus(text('network.status.firewallFriendly'));
      }
      respawnOrb(atGate);
    }
  }));

  // Cooling fans on top of the rack, with a temperature readout.
  const fans = [];
  for (const dz of [-19.3, -16.3]) {
    const ring = addMesh(new THREE.TorusGeometry(0.34, 0.035, 8, 36), steel, -50.05, 4.06, dz);
    ring.rotation.x = Math.PI / 2;
    const blades = new THREE.Group();
    blades.position.set(x - 50.05, 4.06, z + dz);
    group.add(blades);
    for (let i = 0; i < 5; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.015, 0.13), accent);
      blade.rotation.y = i / 5 * Math.PI * 2;
      blade.position.set(Math.cos(i / 5 * Math.PI * 2) * 0.14, 0,
        -Math.sin(i / 5 * Math.PI * 2) * 0.14);
      blades.add(blade);
    }
    fans.push(blades);
  }
  let cooling = true;
  exhibit('ai-network-cooling', () => ({
    target: { x: x - 47.2, z: z - 20.7 }, reach: 1.8,
    name: text('network.cooling.name'),
    verb: cooling ? text('network.cooling.on') : text('network.cooling.off'),
    run: () => {
      cooling = !cooling;
      setStatus(text(cooling ? 'network.status.coolingOn' : 'network.status.coolingOff'));
    }
  }));
  nameplate?.(-30.35, 1.35, -15.2, Math.PI / 2, 'Muse 改装');

  let elapsed = 0;
  hooks.on('frame', dt => {
    // A held cable must keep following the avatar even while its room is hidden.
    if (cableTaken && firstEnd) updateHeldNetworkCable(localPlayer);
    if (!group.visible) return;
    elapsed += dt;
    for (const endpoint of endpoints) {
      const active = !!connected(endpoint);
      const selected = cableTaken && firstEnd === endpoint;
      endpoint.led.color.setHex(active ? 0x48a77d : selected ? 0xc99c54 : 0x34443e);
      endpoint.led.emissive.setHex(active ? 0x37d38a : selected ? 0xb88436 : 0x06110e);
      endpoint.led.emissiveIntensity = active ? 0.9 + Math.sin(elapsed * 4.5) * 0.18 : selected ? 0.8 : 0.16;
    }
    if (speedTest > 0) {
      speedTest -= dt;
      if (speedTest <= 0) {
        const mbps = 680 + links.length * 95 + Math.floor(Math.random() * 90);
        const latency = 1 + Math.floor(Math.random() * 3);
        if (mbps >= 900) missions.speed = true;
        setStatus(text('network.status.pingResult', { mbps, latency }));
      }
    }
    const flow = elapsed * (speedTest > 0 ? 1.6 : 0.24);
    for (const link of links) {
      for (const pulse of link.visuals.filter(mesh => mesh.userData.progress !== undefined)) {
        pulse.position.copy(link.curve.getPointAt((pulse.userData.progress + flow) % 1));
        pulse.scale.setScalar(speedTest > 0 ? 1.8 : 1);
      }
    }
    statusScreen.position.y = 2.46 + Math.sin(elapsed * 0.7) * 0.008;
    const packetSpeed = 0.16 + Math.min(packetScore, 8) * 0.018;
    const packetPhase = (elapsed * packetSpeed) % 2;
    const packetT = packetPhase < 1 ? packetPhase : 2 - packetPhase;
    const packetX = THREE.MathUtils.lerp(packetNodes[0].dx, packetNodes[3].dx, packetT);
    packetOrb.position.set(x + packetX, 1.55 + Math.sin(elapsed * 5) * 0.05, z - 9.45);
    packetGlow.position.copy(packetOrb.position);
    packetGlow.scale.setScalar(1 + Math.sin(elapsed * 6) * 0.18);
    targetRing.position.x = x + packetNodes[packetTarget].dx;
    targetRing.scale.setScalar(1 + Math.sin(elapsed * 4.5) * 0.16);
    firewallBarrier.material.opacity = 0.11 + Math.sin(elapsed * 3.2) * 0.045;
    for (const orb of firewallOrbs) {
      orb.z += dt * orb.speed;
      if (orb.z > -9.6) {
        if (orb.hostile) {
          firewallBreaches++;
          setStatus(text('network.status.firewallBreach', { count: firewallBreaches }));
        }
        respawnOrb(orb);
      }
      orb.mesh.position.set(x - 42.3 + orb.lane,
        1.55 + Math.sin(elapsed * 4 + orb.lane * 3) * 0.16, z + orb.z);
    }
    fans.forEach((fan, i) => {
      fan.rotation.y += dt * (cooling ? 9 + i * 1.5 : 0.6);
    });
    wifiRings.forEach((ring, i) => {
      const phase = (elapsed * 0.45 + i / 3) % 1;
      ring.scale.setScalar(0.5 + phase * 2.6);
      ring.position.y = 3.5 + phase * 0.5;
      ring.material.opacity = 0.5 * (1 - phase);
    });
  });
}
