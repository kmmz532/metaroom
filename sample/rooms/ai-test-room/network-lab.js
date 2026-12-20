import * as THREE from 'three';
import { surface, surfaceUV } from '../surfaces.js';

export function installNetworkLab({ x, z, group, exhibit, hooks, text, colliders }) {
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
  const plane = (dx, y, dz, w, h, mat, ry = 0) => {
    const geometry = new THREE.PlaneGeometry(w, h);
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

  // Continuous wall base, panel joints and corner protection.
  for (const dz of [-26.78, -9.22]) {
    box(-41, 0.42, dz, 21.15, 0.78, 0.11, wallPanel);
    box(-41, 0.84, dz, 21.15, 0.055, 0.14, accent);
    box(-41, 3.58, dz, 21.15, 0.12, 0.12, wallPanel);
    box(-41, 3.48, dz, 21.15, 0.025, 0.07, brass);
  }
  box(-51.78, 0.42, -18, 0.12, 0.78, 17.15, wallPanel);
  box(-51.78, 0.84, -18, 0.14, 0.055, 17.15, accent);
  box(-30.22, 0.42, -18, 0.12, 0.78, 17.15, wallPanel);
  box(-30.22, 0.84, -18, 0.14, 0.055, 17.15, accent);
  for (const dx of [-51.6, -30.4]) {
    box(dx, 1.95, -26.72, 0.14, 3.65, 0.16, steel);
    box(dx, 1.95, -9.28, 0.14, 3.65, 0.16, steel);
  }

  // A darker, acoustically panelled backing makes the equipment rack the focal point.
  box(-51.74, 1.98, -17.8, 0.13, 3.25, 8.2, featurePanel);
  for (const dz of [-21.7, -19.75, -17.8, -15.85, -13.9]) {
    box(-51.64, 1.98, dz, 0.08, 3.1, 0.035, steel);
  }
  box(-51.63, 3.63, -17.8, 0.09, 0.08, 8.25, brass);
  box(-51.63, 0.34, -17.8, 0.09, 0.08, 8.25, brass);

  // Ceiling grid and diffusers: six evenly spaced fixtures, not decorative neon strips.
  for (const dx of [-47.3, -41.0, -34.7]) {
    for (const dz of [-22.2, -13.8]) {
      box(dx, 3.86, dz, 2.55, 0.08, 0.82, lightFrame);
      const diffuser = addMesh(new THREE.BoxGeometry(2.38, 0.035, 0.66),
        new THREE.MeshBasicMaterial({ color: 0xf5f1df }), dx, 3.805, dz);
      diffuser.material.toneMapped = false;
      box(dx, 3.77, dz, 2.42, 0.018, 0.70, accent);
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
  box(-44.95, 0.057, -18, 5.8, 0.018, 0.045, brass);
  box(-42.05, 0.057, -19.85, 0.045, 0.018, 3.7, brass);
  box(-40.55, 0.057, -21.68, 3.0, 0.018, 0.045, brass);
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

  // Main status and instruction board above the cable station.
  const statusCanvas = document.createElement('canvas');
  statusCanvas.width = 1536;
  statusCanvas.height = 512;
  const statusCtx = statusCanvas.getContext('2d');
  const statusTexture = new THREE.CanvasTexture(statusCanvas);
  statusTexture.colorSpace = THREE.SRGBColorSpace;
  statusTexture.anisotropy = 4;
  const statusScreen = addMesh(new THREE.PlaneGeometry(4.9, 1.62),
    new THREE.MeshBasicMaterial({ map: statusTexture, side: THREE.DoubleSide }),
    -38.2, 2.64, -26.68);
  let statusMessage = text('network.status.ready');
  const refreshStatus = () => {
    statusCtx.fillStyle = '#14232d';
    statusCtx.fillRect(0, 0, 1536, 512);
    statusCtx.strokeStyle = '#78aeb4';
    statusCtx.lineWidth = 12;
    statusCtx.strokeRect(20, 20, 1496, 472);
    statusCtx.textAlign = 'left';
    statusCtx.fillStyle = '#9ad6d7';
    statusCtx.font = 'bold 58px sans-serif';
    statusCtx.fillText('NETWORK TRAINING LAB  /  実習案内', 74, 102);
    statusCtx.fillStyle = '#f4f1e8';
    statusCtx.font = 'bold 66px sans-serif';
    statusCtx.fillText(statusMessage, 74, 230, 1370);
    statusCtx.fillStyle = '#d7b777';
    statusCtx.font = 'bold 42px sans-serif';
    statusCtx.fillText('LANケーブル → サーバー ETH0 → L2スイッチ PORT 1〜4', 74, 337, 1380);
    statusCtx.fillStyle = '#c2d0cf';
    statusCtx.font = '36px sans-serif';
    statusCtx.fillText('ケーブルを取る  /  片側を挿す  /  反対側を挿す', 74, 425, 1380);
    statusTexture.needsUpdate = true;
  };
  const setStatus = message => {
    statusMessage = message;
    refreshStatus();
  };
  refreshStatus();

  sign(3.0, 0.92, ctx => {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#9ad6d7';
    ctx.font = 'bold 42px sans-serif';
    ctx.fillText('EQUIPMENT BAY  /  01', 512, 100);
    ctx.fillStyle = '#f4f1e8';
    ctx.font = 'bold 60px sans-serif';
    ctx.fillText('機器ラック', 512, 198);
    ctx.fillStyle = '#d7b777';
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText('SERVER  •  L2 SWITCH', 512, 260);
  }, -45.2, 2.62, -26.68);

  // Entrance marker faces visitors approaching from the west-wing courtyard.
  sign(3.7, 1.16, ctx => {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#a7d8d8';
    ctx.font = 'bold 38px sans-serif';
    ctx.fillText('PRACTICAL TRAINING FACILITY', 512, 78);
    ctx.fillStyle = '#f4f1e8';
    ctx.font = 'bold 74px sans-serif';
    ctx.fillText('ネットワーク実習室', 512, 174);
    ctx.fillStyle = '#d7b777';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText('NETWORK LAB  /  MISSION 01', 512, 252);
  }, -30.23, 3.0, -22.0, Math.PI / 2);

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
  rackBox(-46.52, 3.34, -17.8, 0.10, 0.10, 4.0, accent);
  // Side ventilation, rack-unit marks and cable-management rings.
  for (let i = 0; i < 14; i++) {
    rackBox(-47.55, 0.56 + i * 0.22, -20.0, 1.05, 0.025, 0.018, steel);
  }
  for (const dz of [-19.55, -16.05]) {
    for (let i = 0; i < 5; i++) {
      const loop = rackMesh(new THREE.TorusGeometry(0.14, 0.025, 8, 24), brass,
        -46.95, 1.65 + i * 0.31, dz);
      loop.rotation.y = Math.PI / 2;
    }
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
    rackBox(-46.63, 1.18, -19.42 + i * 0.105, 0.025, 0.025, 0.055, steel);
  }
  for (const dz of [-19.28, -18.92]) rackBox(-46.63, 1.18, dz, 0.025, 0.12, 0.22, blackSteel);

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
    rackBox(-46.62, 2.40, pz, 0.026, 0.045, 0.18, brass);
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
  rackPlate(1.8, 0.52, 'SERVER  /  サーバー', 'ETH0  •  LAN PORT', -46.60, 1.70, -18.8);
  rackPlate(2.0, 0.56, 'L2 SWITCH', '4 × RJ45 PORTS', -46.60, 2.98, -16.8);
  rackPlate(2.6, 0.62, 'RACK 01', 'NETWORK EQUIPMENT', -46.60, 3.54, -17.8);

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
  cableCoil.position.set(x - 36.5, 0.96, z - 23.35);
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

  sign(2.1, 0.66, ctx => {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f4f1e8';
    ctx.font = 'bold 46px sans-serif';
    ctx.fillText('CAT6  /  LAN PATCH', 512, 86);
    ctx.fillStyle = '#9ad6d7';
    ctx.font = 'bold 40px sans-serif';
    ctx.fillText('ケーブル準備台', 512, 246);
  }, -36.5, 0.94, -22.08);

  // Keep the equipment and cable work areas physically separate. A regression guard catches
  // future coordinate edits that accidentally put the two workstations into each other.
  const overlaps = (a, b) =>
    a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
  const rackFootprint = { minX: -51.25, maxX: -49.0, minZ: -20.1, maxZ: -15.5 };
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
    minZ: z + deskFootprint.minZ, maxZ: z + deskFootprint.maxZ, topY: 0.98
  });

  // Interaction ports are positioned at the actual front face of each device.
  let cableTaken = false;
  let firstEnd = null;
  let link = null;
  let cableVisuals = [];
  const cableAssembly = new THREE.Group();
  group.add(cableAssembly);
  const clearCableVisuals = () => {
    for (const visual of cableVisuals) {
      cableAssembly.remove(visual);
      visual.geometry?.dispose();
      if (Array.isArray(visual.material)) visual.material.forEach(mat => mat.dispose());
      else visual.material?.dispose();
    }
    cableVisuals = [];
  };
  const serverLed = new THREE.MeshStandardMaterial({
    color: 0x34443e, emissive: 0x06110e, emissiveIntensity: 0.18
  });
  // Reuse the server LED material created at the front of the server.
  const serverFrontLed = group.children.find(object =>
    object.isMesh && object.material === serverLed
  );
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
  const endpoints = [serverEndpoint, ...switchEndpoints];
  const connected = endpoint => link && (link.a === endpoint || link.b === endpoint);
  const connect = (a, b) => {
    clearCableVisuals();
    const start = a.position.clone().add(new THREE.Vector3(0.16, 0, 0));
    const end = b.position.clone().add(new THREE.Vector3(0.16, 0, 0));
    const middle = start.clone().add(end).multiplyScalar(0.5);
    middle.y = Math.min(start.y, end.y) - 0.28;
    const curve = new THREE.CatmullRomCurve3([
      start,
      new THREE.Vector3(start.x, middle.y, start.z),
      middle,
      new THREE.Vector3(end.x, middle.y, end.z),
      end
    ]);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.035, 8, false),
      new THREE.MeshStandardMaterial({ color: 0x237eae, roughness: 0.58 }));
    cableAssembly.add(tube);
    cableVisuals.push(tube);
    const connectorMat = new THREE.MeshStandardMaterial({ color: 0xd6d8d3, metalness: 0.18, roughness: 0.38 });
    for (const point of [start, end]) {
      const plug = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.13), connectorMat);
      plug.position.copy(point);
      plug.position.x += 0.08;
      cableAssembly.add(plug);
      cableVisuals.push(plug);
    }
    const pulseMat = new THREE.MeshBasicMaterial({ color: 0x9ce3bc });
    for (let i = 0; i < 3; i++) {
      const pulse = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), pulseMat);
      pulse.userData.progress = i / 3;
      cableAssembly.add(pulse);
      cableVisuals.push(pulse);
    }
    link = { a, b, curve };
    cableTaken = false;
    firstEnd = null;
    cableCoil.visible = false;
    setStatus(text('network.status.link'));
  };
  const disconnect = () => {
    clearCableVisuals();
    link = null;
    cableTaken = false;
    firstEnd = null;
    cableCoil.visible = true;
    setStatus(text('network.status.unplugged'));
  };
  const registerPort = (id, endpoint, portName) => {
    exhibit(id, () => ({
      target: { x: endpoint.position.x + 1.25, z: endpoint.position.z },
      reach: 1.65,
      name: connected(endpoint) ? text('network.status.link') : portName,
      verb: connected(endpoint) ? text('network.port.linked') : text('network.port.connect'),
      run: () => {
        if (link) {
          setStatus(text('network.status.already'));
          return;
        }
        if (!cableTaken) {
          setStatus(text('network.status.takeCable'));
          return;
        }
        if (!firstEnd) {
          firstEnd = endpoint;
          setStatus(text('network.status.firstEnd', { device: endpoint.label }));
          return;
        }
        if (firstEnd.kind === endpoint.kind) {
          firstEnd = endpoint;
          setStatus(text('network.status.chooseOther'));
          return;
        }
        connect(firstEnd, endpoint);
      }
    }));
  };
  registerPort('ai-network-server-port', serverEndpoint, text('network.server.port'));
  switchEndpoints.forEach((endpoint, i) => {
    registerPort('ai-network-switch-port-' + (i + 1), endpoint,
      text('network.switch.port', { port: i + 1 }));
  });
  exhibit('ai-network-cable', () => ({
    target: { x: x - 36.5, z: z - 22.2 },
    reach: 1.45,
    name: text('network.cable.name'),
    verb: link ? text('network.cable.unplug') :
      cableTaken ? text('network.cable.putBack') : text('network.cable.pick'),
    run: () => {
      if (link) {
        disconnect();
      } else if (cableTaken) {
        cableTaken = false;
        firstEnd = null;
        cableCoil.visible = true;
        setStatus(text('network.status.ready'));
      } else {
        cableTaken = true;
        setStatus(text('network.status.cableTaken'));
      }
    }
  }));

  let elapsed = 0;
  hooks.on('frame', dt => {
    if (!group.visible) return;
    elapsed += dt;
    for (const endpoint of endpoints) {
      const active = !!connected(endpoint);
      const selected = cableTaken && firstEnd === endpoint;
      endpoint.led.color.setHex(active ? 0x48a77d : selected ? 0xc99c54 : 0x34443e);
      endpoint.led.emissive.setHex(active ? 0x37d38a : selected ? 0xb88436 : 0x06110e);
      endpoint.led.emissiveIntensity = active ? 0.9 + Math.sin(elapsed * 4.5) * 0.18 : selected ? 0.8 : 0.16;
    }
    if (link) {
      for (const pulse of cableVisuals.filter(mesh => mesh.userData.progress !== undefined)) {
        pulse.position.copy(link.curve.getPointAt((pulse.userData.progress + elapsed * 0.24) % 1));
      }
    }
    statusScreen.position.y = 2.64 + Math.sin(elapsed * 0.7) * 0.008;
  });
}
