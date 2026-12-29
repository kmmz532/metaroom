import { staticCanvasTexture } from 'metaroom/canvas-texture.js';
import { drawAiTestMap } from './map.js';
import * as THREE from 'three';
import { createGardenMaterials } from '../garden/materials.js';
import { bench, createKit, flowerBed, lamp, shrub, tree } from '../garden/kit.js';

const rectHole = (minX, minZ, maxX, maxZ) => {
  const hole = new THREE.Path();
  // ShapeGeometry's XY plane is rotated -90° around X, so store -Z here
  // to keep the resulting world-space Z coordinates aligned with the buildings.
  hole.moveTo(minX, -minZ);
  hole.lineTo(minX, -maxZ);
  hole.lineTo(maxX, -maxZ);
  hole.lineTo(maxX, -minZ);
  hole.closePath();
  return hole;
};

export function installNetworkCampus({ x, z, group, box, material, canvasTexture, hooks, colliders, seats, nameplate, isNearby = () => true }) {
  const inset = material(0x485b5a);
  const border = material(0x263c43);
  const brass = material(0xc9a45f);
  const dark = material(0x172630);
  const water = new THREE.MeshStandardMaterial({
    color: 0x438a9a, metalness: 0.22, roughness: 0.2,
    emissive: 0x123944, emissiveIntensity: 0.32
  });

  // One deliberately planned L-shaped site, with separate footprints for both buildings.
  // The north-west footprint is the network lab; the south-east footprint is the casino.
  const site = new THREE.Shape();
  site.moveTo(-55, 69);
  site.lineTo(-3.5, 69);
  site.lineTo(-3.5, 42);
  site.lineTo(-6.2, 42);
  site.lineTo(-6.2, 3);
  site.lineTo(-55, 3);
  site.closePath();
  site.holes.push(rectHole(-52.25, -27.25, -29.75, -8.75));
  site.holes.push(rectHole(-29.25, -62.25, -6.75, -43.75));
  const siteGeometry = new THREE.ShapeGeometry(site, 1);
  siteGeometry.rotateX(-Math.PI / 2);
  const pavingTexture = canvasTexture(256, 256, (ctx, w, h) => {
    const gradient = ctx.createLinearGradient(0, 0, w, h);
    gradient.addColorStop(0, '#7a8582');
    gradient.addColorStop(0.5, '#8b9691');
    gradient.addColorStop(1, '#6d7a76');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(38,60,67,0.55)';
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.beginPath();
    ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h);
    ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2);
    ctx.stroke();
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = i % 3 ? 'rgba(255,255,255,0.08)' : 'rgba(20,34,40,0.12)';
      ctx.fillRect((i * 149) % w, (i * 211) % h, 2.5, 2.5);
    }
  });
  pavingTexture.wrapS = pavingTexture.wrapT = THREE.RepeatWrapping;
  pavingTexture.repeat.set(0.22, 0.22);
  const siteMesh = new THREE.Mesh(siteGeometry,
    new THREE.MeshStandardMaterial({ map: pavingTexture, roughness: 0.9 }));
  siteMesh.position.set(x, -0.012, z);
  siteMesh.receiveShadow = true;
  group.add(siteMesh);

  // A dark stone border makes the property read as one coherent campus rather than loose props.
  box(-55, 0.16, -36, 0.34, 0.32, 66.34, border);
  // South border with a six-metre entrance gap (x -21..-15) to the mob arena.
  box(-38, 0.16, -69, 34, 0.32, 0.34, border);
  box(-9.25, 0.16, -69, 11.5, 0.32, 0.34, border);
  box(-30.515, 0.16, -3, 48.63, 0.32, 0.34, border);
  box(-3.5, 0.16, -63.585, 0.34, 0.32, 11.17, border);
  box(-3.5, 0.16, -44.79, 0.34, 0.32, 5.42, border);

  // Collision walls follow the visible border. The east side remains open at the casino approach.
  const solid = (minX, minZ, maxX, maxZ, topY = 1.2) => colliders.push({
    minX: x + minX, maxX: x + maxX,
    minZ: z + minZ, maxZ: z + maxZ, topY
  });
  solid(-55.18, -69.18, -54.82, -2.82);
  solid(-55.15, -69.18, -21, -68.82);
  solid(-15, -69.18, -3.35, -68.82);
  solid(-55.05, -3.18, -6.15, -2.82);
  solid(-3.68, -69.0, -3.32, -58.0);
  solid(-3.68, -47.5, -3.32, -42.0);

  // Building walls are separate from the campus paving and keep both entrances unobstructed.
  // Network lab: its east-facing door is the gap from Z -19.8 to -16.2.
  solid(-52.16, -27.0, -51.84, -9.0, 4);
  solid(-52.0, -27.16, -30.0, -26.84, 4);
  solid(-52.0, -9.16, -30.0, -8.84, 4);
  solid(-30.16, -27.0, -29.84, -19.8, 4);
  solid(-30.16, -16.2, -29.84, -9.0, 4);

  // Casino: shifted 35 m south; its five-metre east entrance opens onto the promenade.
  solid(-29.16, -62.0, -28.84, -44.0, 4);
  solid(-29.0, -62.16, -7.0, -61.84, 4);
  solid(-29.0, -44.16, -7.0, -43.84, 4);
  solid(-7.16, -62.0, -6.84, -55.5, 4);
  solid(-7.16, -50.5, -6.84, -44.0, 4);

  // The west entrance aligns with the existing gallery B doorway.
  const gateMat = material(0x40565a);
  for (const dz of [-14.7, -9.3]) {
    box(-6.75, 1.75, dz, 0.48, 3.5, 0.48, gateMat);
    box(-6.75, 0.2, dz, 0.82, 0.4, 0.82, brass);
    solid(-7.16, dz - 0.41, -6.34, dz + 0.41, 0.4);
    solid(-6.99, dz - 0.24, -6.51, dz + 0.24, 3.5);
  }
  box(-6.75, 3.5, -12, 0.5, 0.42, 5.8, brass);
  box(-6.75, 3.18, -12, 0.54, 0.12, 5.45, dark);

  // Gate sign: WEST WING / the two destinations are both inside this site.
  const gateCanvas = document.createElement('canvas');
  gateCanvas.width = 1024;
  gateCanvas.height = 320;
  const gateCtx = gateCanvas.getContext('2d', { willReadFrequently: true });
  const gateGradient = gateCtx.createLinearGradient(0, 0, 1024, 320);
  gateGradient.addColorStop(0, '#132a32');
  gateGradient.addColorStop(1, '#49615d');
  gateCtx.fillStyle = gateGradient;
  gateCtx.fillRect(0, 0, 1024, 320);
  gateCtx.strokeStyle = '#d7b777';
  gateCtx.lineWidth = 12;
  gateCtx.strokeRect(18, 18, 988, 284);
  gateCtx.textAlign = 'center';
  gateCtx.fillStyle = '#f5e8c9';
  gateCtx.font = 'bold 96px Georgia';
  gateCtx.fillText('WEST WING', 512, 118);
  gateCtx.fillStyle = '#a9d6d0';
  gateCtx.font = 'bold 36px sans-serif';
  gateCtx.fillText('CASINO  •  NETWORK LAB', 512, 188);
  gateCtx.fillStyle = '#eac77b';
  gateCtx.font = 'bold 46px sans-serif';
  gateCtx.fillText('MOB ARENA ↓', 512, 262);
  const gateTexture = staticCanvasTexture(gateCanvas);
  gateTexture.colorSpace = THREE.SRGBColorSpace;
  const gateSign = new THREE.Mesh(
    new THREE.PlaneGeometry(4.8, 1.28),
    new THREE.MeshBasicMaterial({ map: gateTexture })
  );
  gateSign.position.set(x - 6.47, 3.5, z - 12);
  gateSign.rotation.y = Math.PI / 2;
  group.add(gateSign);
  // A separate outward-facing surface keeps the lettering readable on departure.
  const gateSignBack = new THREE.Mesh(gateSign.geometry, gateSign.material);
  gateSignBack.position.set(x - 7.03, 3.5, z - 12);
  gateSignBack.rotation.y = -Math.PI / 2;
  group.add(gateSignBack);

  // Mob arena wayfinding: the arena hides south of the casino, so name it at
  // the gate (above), at the turn into the casino's east passage, and at the
  // south-border turn west. Gold floor chevrons carry the route between signs.
  const arenaSign = (dx, dz, arrow, detail) => {
    const texture = canvasTexture(640, 256, (ctx, w, h) => {
      ctx.fillStyle = '#172932';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#d7b777';
      ctx.lineWidth = 10;
      ctx.strokeRect(14, 14, w - 28, h - 28);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#eac77b';
      ctx.font = 'bold 72px sans-serif';
      ctx.fillText(`${arrow} モブアリーナ`, w / 2, 112);
      ctx.fillStyle = '#d5e9e9';
      ctx.font = '36px sans-serif';
      ctx.fillText(detail, w / 2, 188);
    });
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(2.3, 0.92),
      new THREE.MeshBasicMaterial({ map: texture })
    );
    panel.position.set(x + dx, 1.72, z + dz);
    group.add(panel);
    box(dx, 1.72, dz - 0.05, 2.38, 1.0, 0.08, dark);
    box(dx, 0.62, dz - 0.05, 0.14, 1.24, 0.14, dark);
    box(dx, 0.08, dz - 0.05, 0.52, 0.16, 0.52, brass);
    solid(dx - 0.26, dz - 0.31, dx + 0.26, dz + 0.21, 0.16);
    solid(dx - 0.07, dz - 0.12, dx + 0.07, dz + 0.02, 1.24);
  };
  // Facing north, so southbound walkers read them before each turn.
  arenaSign(-10.7, -43.0, '↓', 'カジノ東側を南へ');
  arenaSign(-4.5, -66.6, '←', '南端を西へ');
  const chevronMat = new THREE.MeshStandardMaterial({
    color: 0xeac77b, emissive: 0xa97b1e, emissiveIntensity: 0.75, roughness: 0.4
  });
  const floorArrow = (dx, dz, dirX, dirZ) => {
    const heading = Math.atan2(dirZ, dirX);
    for (const side of [-1, 1]) {
      const armAngle = heading + side * 2.44; // arms trail back from the tip
      const arm = box(
        dx + dirX * 0.3 + Math.cos(armAngle) * 0.28, 0.055,
        dz + dirZ * 0.3 + Math.sin(armAngle) * 0.28,
        0.62, 0.03, 0.15, chevronMat
      );
      arm.rotation.y = -armAngle;
    }
  };
  for (const dz of [-20, -32, -41]) floorArrow(-8.4, dz, 0, -1);
  for (const dz of [-57, -63]) floorArrow(-5.2, dz, 0, -1);
  for (const dx of [-8, -12]) floorArrow(dx, -67.4, -1, 0);
  floorArrow(-18, -67.4, 0, -1);

  // The threshold pad bridges the gallery's west doorway to the new site paving.
  box(-7.0, 0.018, -12, 2.4, 0.036, 3.6, inset);
  box(-7.0, 0.042, -12, 0.06, 0.012, 3.2, brass);

  // Two broad stone routes leave the gallery, branch to the network lab, and continue to the casino.
  box(-8.4, 0.018, -30, 3.0, 0.036, 36, inset);
  // End the branch at the west edge of the main promenade (X -9.9).
  box(-20.2, 0.018, -18, 20.6, 0.036, 3.4, inset);
  box(-6.8, 0.018, -46, 3.2, 0.036, 3.2, inset);
  box(-5.2, 0.018, -53, 3.0, 0.036, 19, inset);
  // Narrow brass inlays make the two routes legible from above and at walking height.
  box(-8.4, 0.041, -30, 0.055, 0.012, 35.6, brass);
  box(-19.0, 0.041, -18, 22.6, 0.012, 0.055, brass);
  box(-5.2, 0.041, -53, 0.055, 0.012, 18.6, brass);

  // Glowing guide strips run beside the brass inlays, like lit network paths.
  const guideGlow = new THREE.MeshStandardMaterial({
    color: 0x9ee2dc, emissive: 0x2a9db8, emissiveIntensity: 1.1, roughness: 0.4
  });
  box(-8.02, 0.045, -30, 0.05, 0.014, 35.6, guideGlow);
  box(-19.0, 0.045, -17.62, 22.6, 0.014, 0.05, guideGlow);
  box(-4.82, 0.045, -53, 0.05, 0.014, 18.6, guideGlow);
  const bollardTop = new THREE.MeshStandardMaterial({
    color: 0xfff2c4, emissive: 0xffb52e, emissiveIntensity: 1.4, roughness: 0.4
  });
  for (const [dx, dz] of [
    [-9.7, -22], [-9.7, -32], [-9.7, -42], [-14, -16.2], [-24, -16.2],
    [-6.5, -48], [-6.5, -58]
  ]) {
    box(dx, 0.32, dz, 0.16, 0.64, 0.16, dark);
    box(dx, 0.68, dz, 0.2, 0.09, 0.2, bollardTop);
  }

  // A formal central court separates the two buildings and gives the site a memorable centre.
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.55, 3.8, 0.28, 12), dark);
  plinth.position.set(x - 21.5, 0.14, z - 38.0);
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);
  const waterMesh = new THREE.Mesh(new THREE.CylinderGeometry(3.18, 3.25, 0.06, 12), water);
  waterMesh.position.set(x - 21.5, 0.31, z - 38.0);
  group.add(waterMesh);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.09, 8, 48), brass);
  rim.rotation.x = Math.PI / 2;
  rim.position.set(x - 21.5, 0.34, z - 38.0);
  group.add(rim);
  solid(-25.3, -41.8, -17.7, -34.2, 0.28);
  // The court centrepiece is a network node: a glowing orb in orbiting rings
  // above the fountain, with ripples spreading across the water.
  const nodePillar = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 1.5, 12), dark);
  nodePillar.position.set(x - 21.5, 1.05, z - 38.0);
  nodePillar.castShadow = true;
  group.add(nodePillar);
  const nodeOrb = new THREE.Mesh(new THREE.SphereGeometry(0.52, 24, 18),
    new THREE.MeshStandardMaterial({
      color: 0x7dd3fc, emissive: 0x1d7ab0, emissiveIntensity: 0.9,
      transparent: true, opacity: 0.92, roughness: 0.25
    }));
  nodeOrb.position.set(x - 21.5, 2.25, z - 38.0);
  group.add(nodeOrb);
  const nodeRings = [];
  for (const [radius, color] of [[0.85, 0x5eead4], [1.05, 0xf2d58a], [1.25, 0xf472b6]]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.028, 8, 64),
      new THREE.MeshStandardMaterial({
        color, emissive: color, emissiveIntensity: 0.85, roughness: 0.35
      }));
    ring.position.copy(nodeOrb.position);
    group.add(ring);
    nodeRings.push(ring);
  }
  const ripples = [];
  for (let i = 0; i < 3; i++) {
    const ripple = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.018, 6, 48),
      new THREE.MeshBasicMaterial({
        color: 0x9ee2dc, transparent: true, opacity: 0.6, depthWrite: false
      }));
    ripple.rotation.x = Math.PI / 2;
    ripple.position.set(x - 21.5, 0.36, z - 38.0);
    group.add(ripple);
    ripples.push(ripple);
  }
  let campusElapsed = 0;
  hooks?.on('frame', dt => {
    if (!group.visible) return;
    campusElapsed += dt;
    nodeOrb.position.y = 2.25 + Math.sin(campusElapsed * 1.1) * 0.09;
    nodeOrb.material.emissiveIntensity = 0.85 + Math.sin(campusElapsed * 2.2) * 0.2;
    nodeRings.forEach((ring, i) => {
      ring.position.y = nodeOrb.position.y;
      ring.rotation.x = campusElapsed * (0.5 + i * 0.22);
      ring.rotation.y = campusElapsed * (0.35 + i * 0.18);
    });
    ripples.forEach((ripple, i) => {
      const phase = (campusElapsed * 0.28 + i / 3) % 1;
      ripple.scale.setScalar(0.6 + phase * 4.2);
      ripple.material.opacity = 0.55 * (1 - phase);
    });
    guideGlow.emissiveIntensity = 1.0 + Math.sin(campusElapsed * 2.4) * 0.3;
  }, { active: () => group.visible && isNearby(nodeOrb.position, 24) });
  nameplate?.(-7.02, 1.45, -9.3, -Math.PI / 2, 'Muse 改装');

  // A two-sided directory faces the open court; building positions are now intentionally spaced.
  const directoryCanvas = document.createElement('canvas');
  directoryCanvas.width = 648;
  directoryCanvas.height = 768;
  const directoryCtx = directoryCanvas.getContext('2d', { willReadFrequently: true });
  drawAiTestMap(directoryCtx, directoryCanvas.width, directoryCanvas.height, { x: -13, z: -29.18 });
  const directoryTexture = staticCanvasTexture(directoryCanvas);
  directoryTexture.colorSpace = THREE.SRGBColorSpace;
  const directory = new THREE.Mesh(
    new THREE.PlaneGeometry(2.7, 3.2),
    new THREE.MeshBasicMaterial({ map: directoryTexture, side: THREE.DoubleSide })
  );
  // Keep the directory outside the promenade and garden approach, between the two routes.
  // Each face sits just outside the 0.22 m post.
  directory.name = 'ai-test-room-map-front';
  directory.position.set(x - 13.0, 2.05, z - 29.18);
  group.add(directory);
  const directoryBack = new THREE.Mesh(directory.geometry, directory.material);
  directory.material.side = THREE.FrontSide;
  directoryBack.name = 'ai-test-room-map-back';
  directoryBack.position.copy(directory.position);
  directoryBack.rotation.y = Math.PI;
  directoryBack.position.z -= 0.24;
  group.add(directoryBack);
  box(-13.0, 1.02, -29.3, 0.22, 2.04, 0.22, dark);
  box(-13.0, 0.12, -29.3, 0.8, 0.24, 0.8, brass);
  solid(-13.4, -29.7, -12.6, -28.9, 0.24);
  solid(-13.11, -29.41, -12.89, -29.19, 3.0);

  // Reuse the garden's masonry planters, shrubs and lanterns to soften the campus edges.
  const garden = createGardenMaterials({ loadTextures: false });
  const decorRoot = new THREE.Group();
  decorRoot.position.set(x, 0, z);
  group.add(decorRoot);
  const kit = createKit(decorRoot, { x, z }, garden);
  flowerBed(kit, garden, -44, -5.6, { width: 13, depth: 1.2, columns: 7, rows: 1 });
  flowerBed(kit, garden, -46, -66.1, { width: 13, depth: 1.15, columns: 7, rows: 1, offset: 2 });
  flowerBed(kit, garden, -8.5, -65.2, { width: 7, depth: 1.15, columns: 5, rows: 1, offset: 1 });
  for (const [dx, dz, variant] of [
    [-53.2, -12, 0], [-53.2, -25, 1], [-53.2, -47, 2],
    [-39, -5.5, 1], [-27, -66.0, 2], [-12.8, -66.5, 0]
  ]) shrub(kit, garden, dx, dz, variant);
  for (const [dx, dz] of [
    [-53.3, -5.5], [-53.3, -36], [-53.3, -65],
    [-40, -66]
  ]) lamp(kit, garden, dx, dz);
  // A quiet pocket west of the fountain, away from both building approaches.
  // The benches face the water, with a clear walking strip between them and the rim.
  for (const dz of [-35.8, -40.2]) {
    bench(kit, garden, -29, dz, { faceYaw: Math.PI / 2, length: 2.2 });
  }
  // Open-sided timber pergola over the quiet seating pocket. The roof
  // filters the sky into alternating bands while leaving the fountain view open.
  const pergolaWood = material(0x79583e);
  const pergolaCap = material(0x394d46);
  for (const dx of [-31.1, -27.2]) {
    for (const dz of [-43, -33.8]) {
      box(dx, 1.45, dz, 0.22, 2.9, 0.22, pergolaWood);
      solid(dx - 0.11, dz - 0.11, dx + 0.11, dz + 0.11, 2.9);
    }
    box(dx, 2.94, -38.4, 0.24, 0.24, 9.6, pergolaCap);
  }
  for (let i = 0; i < 12; i++) {
    box(-29.15, 3.12, -43 + i * 0.84, 4.3, 0.16, 0.15, pergolaWood);
  }
  flowerBed(kit, garden, -33.5, -38, { width: 4.4, depth: 1.5, columns: 4, rows: 1 });
  lamp(kit, garden, -30.8, -38);
  nameplate?.(-33.5, 0.65, -37.18, 0, 'by GPT');
  // A grove in the unused western court: two planted islands frame a
  // walkable clearing, with a bench facing the trees rather than the fountain.
  for (const [dx, dz, leaves] of [[-45, -34, 0], [-45, -48, 2]]) {
    kit.ground(dx, dz, 8, 6, garden.grass, 0.012);
    tree(kit, garden, dx - 1.6, dz, { height: 2.8, crown: 1.6, leaves });
    tree(kit, garden, dx + 1.6, dz + 0.8, { height: 2.3, crown: 1.25, leaves: leaves + 1 });
    shrub(kit, garden, dx - 2.5, dz + 1.9, leaves);
    shrub(kit, garden, dx + 2.5, dz - 1.9, leaves + 1);
  }
  bench(kit, garden, -45, -40, { faceYaw: Math.PI, length: 2.4 });
  // Connect the clearing to the existing pergola without crossing its posts.
  box(-38.5, 0.018, -41, 7, 0.036, 2.2, inset);
  nameplate?.(-45, 0.65, -37.2, 0, 'by GPT');

  // A small rain garden gives the grove a second destination. The shallow
  // basin is recessed visually into a stone surround, not into the walkable floor.
  const rainStone = material(0x65736a);
  const rainWater = material(0x476d68);
  const rainCentre = { x: -43, z: -57 };
  const rainBasin = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.25, 0.32, 24), rainStone);
  rainBasin.position.set(x + rainCentre.x, 0.16, z + rainCentre.z);
  group.add(rainBasin);
  const rainSurface = new THREE.Mesh(new THREE.CircleGeometry(1.88, 32), rainWater);
  rainSurface.rotation.x = -Math.PI / 2;
  rainSurface.position.set(x + rainCentre.x, 0.325, z + rainCentre.z);
  group.add(rainSurface);
  kit.round(rainCentre.x, rainCentre.z, 2.25, { topY: 0.32 });
  for (const [dx, dz, variant] of [[-2.8, -1.5, 0], [2.8, -1.5, 1], [0, -3, 2]]) {
    shrub(kit, garden, rainCentre.x + dx, rainCentre.z + dz, variant);
  }
  bench(kit, garden, -43, -53.5, { faceYaw: Math.PI, length: 2.2 });
  // The west-side approach leaves the existing southern grove and bench clear.
  kit.ground(-49.5, -53.5, 1.8, 9, garden.stone, 0.025);
  kit.ground(-46.25, -57, 4.7, 1.8, garden.stone, 0.025);
  nameplate?.(-43, 0.65, -59.5, 0, 'by GPT');

  // A dry stream of stepping stones links the rain garden to the eastern
  // edge of the grove, giving the quiet court a second walking route.
  const streamBed = material(0x52665f);
  kit.ground(-37, -53, 2.6, 12, streamBed, 0.016);
  const steppingStone = kit.cylinder(0.48, 0.52, 0.045, 7);
  for (let i = 0; i < 10; i++) {
    const stone = kit.mesh(steppingStone, rainStone,
      -37 + Math.sin(i * 1.4) * 0.35, 0.04, -47.6 - i * 1.2);
    stone.rotation.y = i * 0.8;
  }
  // Low planting frames the route without blocking the walking surface.
  for (const dz of [-49, -54, -59]) {
    shrub(kit, garden, -38.7, dz, 1);
    shrub(kit, garden, -35.3, dz + 0.5, 2);
  }
  nameplate?.(-38.7, 0.65, -58.1, 0, 'by GPT'); // in front of the shrub at -59

  // Join the grove and dry stream with flush stone paths, keeping the
  // planted islands and seating clear.
  kit.ground(-40, -44.8, 2.0, 5.4, garden.stone, 0.025);
  kit.ground(-38.5, -47.5, 3.0, 2.0, garden.stone, 0.031);
  kit.ground(-39.8, -57, 3.0, 1.8, garden.stone, 0.025);
  lamp(kit, garden, -40, -59.8);

  // A small geological collection gives the western garden a distinct destination.
  // Keep the display west of the dry stream and north of the boundary flower bed.
  const rockShelf = material(0x716d63);
  const rockPalette = [material(0x454b50), material(0x9b8170), material(0xc2b9a4)];
  kit.ground(-35, -63, 5.4, 2.4, garden.stone, 0.025);
  kit.box(-35, 0.32, -63.5, 4.6, 0.64, 0.85, rockShelf);
  kit.solid(-35, -63.5, 4.6, 0.85, { topY: 0.64 });
  const specimenGeometry = kit.ico(1, 0);
  for (const [i, dx, height] of [[0, -36.5, 0.38], [1, -35, 0.52], [2, -33.5, 0.32]]) {
    const specimen = kit.mesh(specimenGeometry, rockPalette[i], dx, 0.64 + height * 0.5, -63.5);
    specimen.scale.set(0.42, height * 0.5, 0.32);
    specimen.rotation.y = i * 1.2;
  }
  nameplate?.(-35, 0.78, -63.02, 0, 'by GPT');

  // A sheltered reading nook between the lab and the woodland clearing.
  // The open south side faces the grove; the north wall is the windbreak.
  kit.ground(-43, -29.5, 5.6, 3.2, garden.stone, 0.027);
  const shelterWood = material(0x68513d);
  for (const dx of [-45.5, -40.5]) {
    for (const dz of [-30.9, -28.1]) {
      kit.box(dx, 1.3, dz, 0.18, 2.6, 0.18, shelterWood);
      kit.solid(dx, dz, 0.18, 0.18, { height: 2.6 });
    }
  }
  kit.box(-43, 2.65, -29.5, 5.6, 0.18, 3.4, pergolaCap);
  kit.box(-43, 1.15, -28.1, 4.8, 2.3, 0.12, shelterWood);
  kit.solid(-43, -28.1, 4.8, 0.12, { height: 2.3 });
  bench(kit, garden, -43, -28.75, { faceYaw: Math.PI, length: 2.8 });
  nameplate?.(-40.5, 1.25, -31.03, Math.PI, 'by GPT');

  // A small outdoor map makes the woodland destinations legible from the
  // central court. North is up (positive local Z).
  const mapTexture = canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#172630';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f3e8cf';
    ctx.font = 'bold 28px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('WOODLAND WALK', 256, 42);
    const point = (dx, dz) => [55 + (dx + 52) * 10, 85 + (-dz - 28) * 10];
    ctx.strokeStyle = '#a9d6d0';
    ctx.lineWidth = 5;
    ctx.beginPath();
    for (const [i, p] of [[0, [-29, -32.5]], [1, [-29, -41]], [2, [-40, -41]], [3, [-40, -47.5]], [4, [-37, -47.5]], [5, [-37, -57]], [6, [-40, -57]]]) {
      const [px, py] = point(...p);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
    // Show the western overlook approach as a branch of the woodland walk.
    ctx.beginPath();
    for (const [i, dx] of [-40, -47.5, -51.15, -53].entries()) {
      const [px, py] = point(dx, -41);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.font = '20px sans-serif';
    ctx.textAlign = 'left';
    for (const [dx, dz, label] of [[-43, -29.5, 'Shelter'], [-45, -40, 'Grove'], [-43, -57, 'Rain garden'], [-35, -63, 'Rock display'], [-29, -38, 'Pergola'], [-53, -41, 'Overlook']]) {
      const [px, py] = point(dx, dz);
      ctx.fillStyle = '#d7b777';
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f3e8cf';
      // Keep adjacent grove and overlook labels on separate rows.
      ctx.fillText(label, px + 10, py + (label === 'Overlook' ? 29 : 7));
    }
    ctx.fillStyle = '#a9d6d0';
    ctx.fillText('N ↑', 32, 82);
  });
  const mapBoard = new THREE.Mesh(new THREE.PlaneGeometry(1.45, 1.45),
    new THREE.MeshBasicMaterial({ map: mapTexture }));
  mapBoard.position.set(x - 34, 1.55, z - 32.8);
  group.add(mapBoard);
  kit.box(-34, 1.55, -32.86, 1.53, 1.53, 0.1, dark);
  kit.box(-34, 0.65, -32.86, 0.16, 1.3, 0.16, dark);
  kit.solid(-34, -32.86, 1.53, 0.18, { minY: 0.78, height: 2.32 });
  kit.solid(-34, -32.86, 0.16, 0.16, { height: 1.3 });
  nameplate?.(-34, 0.68, -32.75, 0, 'by GPT');

  // A planted understory softens the broad paved strip south of the lab.
  // Keep the shelter, grove, and their approaches open on the eastern side.
  kit.ground(-51, -30.5, 4.0, 4.2, garden.grass, 0.018);
  tree(kit, garden, -51.7, -30.8, { height: 2.5, crown: 1.3, leaves: 1 });
  shrub(kit, garden, -52.2, -29.2, 2);
  shrub(kit, garden, -49.7, -31.7, 0);
  nameplate?.(-49.2, 0.65, -29, 0, 'by GPT');

  // A small terraced overlook turns the unused western strip into a place
  // to look across the grove. Each tread is a separate walkable support.
  const terraceStone = material(0x69766d);
  const terraceDeck = material(0x8c8170);
  for (let i = 0; i < 4; i++) {
    const height = (i + 1) * 0.15;
    const dx = -49.5 - i * 0.65;
    // The landing below takes over from the top tread.
    if (i < 3) kit.box(dx, height / 2, -41, 0.65, height, 2.4, terraceStone);
    kit.solid(dx, -41, 0.65, 2.4, { topY: height });
  }
  kit.box(-53, 0.3, -41, 3.1, 0.6, 4.2, terraceDeck);
  kit.solid(-53, -41, 3.1, 4.2, { topY: 0.6 });
  // Bridge the final tread to the deck and keep the western edge inside the campus.
  // The landing is level with both surfaces, so no jump is required.
  kit.box(-51.2875, 0.3, -41, 0.325, 0.6, 2.4, terraceDeck);
  kit.solid(-51.15, -41, 0.6, 2.4, { topY: 0.6 });
  // A flush approach makes the overlook a visible destination from the grove.
  kit.ground(-47.5, -41, 3.35, 2.4, garden.stone, 0.025);
  // Low parapets protect the three outer edges; the stair remains open.
  for (const dz of [-43, -39]) {
    kit.box(-53, 0.88, dz, 3.1, 0.56, 0.2, terraceStone);
    kit.solid(-53, dz, 3.1, 0.2, { minY: 0.6, topY: 1.16 });
  }
  kit.box(-54.45, 0.88, -41, 0.2, 0.56, 3.8, terraceStone);
  kit.solid(-54.45, -41, 0.2, 3.8, { minY: 0.6, topY: 1.16 });
  nameplate?.(-54.32, 0.95, -41, Math.PI / 2, 'by GPT');

  // A low meadow frames the western boundary between the overlook and rain garden.
  // Leave the west-side rain garden approach and the overlook stairs unobstructed.
  kit.ground(-52.2, -48.5, 3.6, 6.0, garden.grass, 0.018);
  for (const [dx, dz, variant] of [
    [-53.3, -46.5, 0], [-51.4, -48.1, 1], [-53.1, -50.5, 2]
  ]) shrub(kit, garden, dx, dz, variant);
  tree(kit, garden, -52.8, -48.6, { height: 2.7, crown: 1.4, leaves: 2 });
  nameplate?.(-51.0, 0.65, -46.1, 0, 'by GPT');

  colliders.push(...kit.colliders);
  seats.push(...kit.seats);

  // A dedicated garden approach branches from the main promenade to the
  // fountain's north edge. Stop before the basin collider, leaving its rim clear.
  box(-19.45, 0.018, -32.5, 19.1, 0.036, 2.4, inset);
  box(-19.45, 0.041, -32.5, 18.7, 0.012, 0.055, brass);
  // A single continuous strip avoids overlapping coplanar paving at the court approach.
  box(-29.0, 0.018, -33.35, 2.4, 0.036, 1.7, inset);

  // A direct pedestrian link from the lab approach to the garden closes the
  // walking loop. Its ends meet the existing paths without coplanar overlap.
  box(-27, 0.018, -25.5, 2.4, 0.036, 11.6, inset);
  box(-27, 0.041, -25.5, 0.055, 0.012, 11.2, brass);

  // Fine floor joints describe the site as a finished public courtyard.
  for (const dz of [-8, -24, -45, -66]) {
    box(-31, 0.006, dz, 0.035, 0.012, 1.8, brass);
  }
  for (const dx of [-50, -38, -26, -14]) {
    box(dx, 0.006, -37.5, 1.8, 0.012, 0.035, brass);
  }
}
