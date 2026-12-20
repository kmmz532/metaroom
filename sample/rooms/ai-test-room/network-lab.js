import * as THREE from 'three';

export function installNetworkLab({ x, z, group, box, material, exhibit, hooks, text, colliders }) {
  const cx = -41, cz = -18;
  const wall = material(0x253747), inner = material(0x354b5c);
  const trim = material(0x53c9d8), dark = material(0x101c29);
  const floor = material(0x46535d), metal = material(0x687987);
  const floorZone = material(0x263b47), floorEdge = material(0xc99a43);
  const deskWood = material(0x72543e), panelMat = material(0x1b2b38);
  const rubber = material(0x17232c), lightTrim = material(0x9beaf0);
  const serverMat = material(0x263747), switchMat = material(0x304d62);
  const socketMat = material(0x101820);
  const gold = material(0xd4a45e);
  const addMesh = (geometry, mat, dx, y, dz, ry = 0) => {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.set(x + dx, y, z + dz);
    mesh.rotation.y = ry;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  // A compact industrial room directly west of the casino.
  box(cx, -0.1, cz, 22, 0.2, 18, floor);
  box(cx, 0.015, cz, 18.8, 0.025, 15.1, inner);
  box(-52, 2, cz, 0.3, 4, 18, wall);
  box(cx, 2, -27, 22, 4, 0.3, wall);
  box(cx, 2, -9, 22, 4, 0.3, wall);
  // The east wall has a wide opening facing the west-wing courtyard.
  box(-30, 2, -23.4, 0.3, 4, 7.2, wall);
  box(-30, 2, -12.6, 0.3, 4, 7.2, wall);
  for (const dz of [-19.8, -16.2]) {
    box(-30, 1.95, dz, 0.38, 3.9, 0.22, trim);
    box(-30.04, 0.16, dz, 0.52, 0.24, 0.34, gold);
  }
  box(-30, 3.88, -18, 0.42, 0.2, 3.9, gold);
  box(-29.5, 0.055, -18, 1.0, 0.11, 3.6, trim);
  // Finished interior: layered wall wainscoting, acoustic ceiling and a clear entrance frame.
  box(cx, 3.98, cz, 21.8, 0.16, 17.8, dark);
  for (const dz of [-26.62, -9.38]) {
    box(cx, 0.38, dz, 21.2, 0.72, 0.12, inner);
    box(cx, 0.79, dz, 21.2, 0.07, 0.16, trim);
    box(cx, 3.68, dz, 21.2, 0.16, 0.12, dark);
    box(cx, 3.54, dz, 21.2, 0.045, 0.08, trim);
  }
  for (const dx of [-51.82, -30.18]) {
    box(dx, 0.38, cz, 0.12, 0.72, 17.1, inner);
    box(dx, 0.79, cz, 0.16, 0.07, 17.1, trim);
    box(dx, 3.68, cz, 0.12, 0.16, 17.1, dark);
  }
  // Ceiling coffers and ventilation panels give the room a finished technical-facility look.
  for (const dx of [-49.5, -45.5, -41.5, -37.5, -33.5]) {
    box(dx, 3.88, -18, 2.8, 0.045, 0.32, panelMat);
    box(dx, 3.875, -18, 2.2, 0.018, 0.08, trim);
  }
  box(-32.8, 3.86, -18, 1.8, 0.06, 2.4, panelMat);
  for (let i = 0; i < 7; i++) box(-32.8, 3.82, -18.9 + i * 0.3, 1.5, 0.025, 0.045, metal);

  // Two clearly separated work zones with yellow safety borders and a marked service aisle.
  box(-46.7, 0.022, -18, 6.0, 0.044, 7.1, rubber);
  box(-46.7, 0.048, -18, 5.72, 0.018, 6.82, floorZone);
  box(-46.7, 0.061, -21.35, 5.72, 0.025, 0.055, floorEdge);
  box(-46.7, 0.061, -14.65, 5.72, 0.025, 0.055, floorEdge);
  box(-49.42, 0.061, -18, 0.055, 0.025, 6.7, floorEdge);
  box(-43.98, 0.061, -18, 0.055, 0.025, 6.7, floorEdge);
  box(-36.5, 0.022, -22.65, 6.2, 0.044, 5.0, rubber);
  box(-36.5, 0.048, -22.65, 5.92, 0.018, 4.72, floorZone);
  box(-36.5, 0.061, -25.0, 5.92, 0.025, 0.055, floorEdge);
  box(-36.5, 0.061, -20.3, 5.92, 0.025, 0.055, floorEdge);
  box(-39.42, 0.061, -22.65, 0.055, 0.025, 4.65, floorEdge);
  box(-33.58, 0.061, -22.65, 0.055, 0.025, 4.65, floorEdge);
  // A yellow floor cable-route stripe connects the cable station to the equipment rack.
  box(-41.55, 0.035, -18.0, 4.55, 0.018, 0.16, floorEdge);
  for (const dx of [-43.1, -41.7, -40.3]) {
    const arrow = addMesh(new THREE.ConeGeometry(0.18, 0.42, 3),
      floorEdge, dx, 0.18, -18.0);
    arrow.rotation.z = -Math.PI / 2;
  }

  // Station identifiers: raised enamel signs, readable before approaching each object.
  const makeSign = (width, height, draw, dx, y, dz, rotation = 0) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1024; canvas.height = 320;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#122430'; ctx.fillRect(0, 0, 1024, 320);
    ctx.strokeStyle = '#70dbe4'; ctx.lineWidth = 12; ctx.strokeRect(15, 15, 994, 290);
    draw(ctx);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const mesh = addMesh(new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide }),
      dx, y, dz, rotation);
    return mesh;
  };
  makeSign(3.25, 1.0, ctx => {
    ctx.textAlign = 'center'; ctx.fillStyle = '#80e4ed';
    ctx.font = 'bold 46px sans-serif'; ctx.fillText('01  /  CABLE STATION', 512, 92);
    ctx.fillStyle = '#f5f8f8'; ctx.font = 'bold 68px sans-serif';
    ctx.fillText('LANケーブル準備', 512, 204);
  }, -36.5, 2.72, -9.23, Math.PI);
  makeSign(2.9, 0.82, ctx => {
    ctx.textAlign = 'center'; ctx.fillStyle = '#80e4ed';
    ctx.font = 'bold 46px sans-serif'; ctx.fillText('02  /  RACK ZONE', 512, 88);
    ctx.fillStyle = '#f5f8f8'; ctx.font = 'bold 61px sans-serif';
    ctx.fillText('サーバー・スイッチ', 512, 202);
  }, -46.7, 3.55, -15.6, Math.PI / 2);

  // Wall ribs, illuminated floor guides and suspended light bars.
  for (const dz of [-25.4, -22.6, -13.4, -10.6]) {
    box(-51.78, 1.95, dz, 0.12, 3.55, 0.18, trim);
  }
  for (const dx of [-49.5, -44, -38.5, -33]) {
    box(dx, 0.03, -26.78, 0.08, 0.035, 0.28, trim);
    box(dx, 0.03, -9.22, 0.08, 0.035, 0.28, trim);
  }
  for (const dx of [-48, -43.5, -39, -34.5]) {
    box(dx, 3.62, -18, 3.25, 0.08, 0.18, dark);
    const lamp = addMesh(new THREE.BoxGeometry(2.85, 0.055, 0.62),
      new THREE.MeshBasicMaterial({ color: 0xc8fbff }), dx, 3.56, -18);
    lamp.material.toneMapped = false;
  }

  // Door-facing sign: visible from the casino as well as from the passage.
  const signCanvas = document.createElement('canvas');
  signCanvas.width = 1024;
  signCanvas.height = 320;
  const signCtx = signCanvas.getContext('2d');
  const signGradient = signCtx.createLinearGradient(0, 0, 1024, 320);
  signGradient.addColorStop(0, '#142433');
  signGradient.addColorStop(1, '#24536a');
  signCtx.fillStyle = signGradient;
  signCtx.fillRect(0, 0, 1024, 320);
  signCtx.strokeStyle = '#68dce8';
  signCtx.lineWidth = 12;
  signCtx.strokeRect(18, 18, 988, 284);
  signCtx.textAlign = 'center';
  signCtx.fillStyle = '#e7fbff';
  signCtx.font = 'bold 112px sans-serif';
  signCtx.fillText('NETWORK LAB', 512, 118);
  signCtx.fillStyle = '#f4fbfa';
  signCtx.font = 'bold 58px sans-serif';
  signCtx.fillText('ネットワーク実習室', 512, 196);
  signCtx.fillStyle = '#83dce6';
  signCtx.font = 'bold 34px sans-serif';
  signCtx.fillText('MISSION 01  /  LAN物理接続', 512, 260);
  const signTexture = new THREE.CanvasTexture(signCanvas);
  signTexture.colorSpace = THREE.SRGBColorSpace;
  addMesh(new THREE.PlaneGeometry(3.5, 1.1),
    new THREE.MeshBasicMaterial({ map: signTexture, side: THREE.DoubleSide }),
    -30.23, 3.02, -22.0, Math.PI / 2);

  // Status screen on the back wall, refreshed whenever the player changes a connection.
  const statusCanvas = document.createElement('canvas');
  statusCanvas.width = 1536;
  statusCanvas.height = 512;
  const statusCtx = statusCanvas.getContext('2d');
  const statusTexture = new THREE.CanvasTexture(statusCanvas);
  statusTexture.colorSpace = THREE.SRGBColorSpace;
  const statusScreen = addMesh(new THREE.PlaneGeometry(4.8, 1.58),
    new THREE.MeshBasicMaterial({ map: statusTexture, side: THREE.DoubleSide }),
    -38.2, 2.62, -26.68);
  let statusMessage = text('network.status.ready');
  const refreshStatus = () => {
    statusCtx.fillStyle = '#0b1722';
    statusCtx.fillRect(0, 0, 1536, 512);
    statusCtx.strokeStyle = '#4fc6d6';
    statusCtx.lineWidth = 12;
    statusCtx.strokeRect(20, 20, 1496, 472);
    statusCtx.textAlign = 'left';
    statusCtx.fillStyle = '#80e4ed';
    statusCtx.font = 'bold 58px sans-serif';
    statusCtx.fillText('NETWORK LAB  /  MISSION 01', 74, 104);
    statusCtx.fillStyle = '#f3f7f8';
    statusCtx.font = 'bold 66px sans-serif';
    statusCtx.fillText(statusMessage, 74, 238, 1370);
    statusCtx.fillStyle = '#86a7b5';
    statusCtx.font = 'bold 42px sans-serif';
    statusCtx.fillText('LANケーブル → サーバー ETH0 → L2スイッチ PORT 1〜4', 74, 342, 1380);
    statusCtx.fillStyle = '#d7b777';
    statusCtx.font = '36px sans-serif';
    statusCtx.fillText('ケーブルを手に取る  /  片側を挿す  /  反対側を挿す', 74, 430, 1380);
    statusTexture.needsUpdate = true;
  };
  const setStatus = message => {
    statusMessage = message;
    refreshStatus();
  };
  refreshStatus();

  // A 19-inch rack with a server and a four-port Layer 2 switch.
  box(-47.55, 1.95, -17.8, 1.85, 3.82, 4.35, dark);
  box(-47.55, 3.91, -17.8, 2.05, 0.16, 4.48, metal);
  box(-47.55, 0.12, -17.8, 2.05, 0.24, 4.48, metal);
  // Front uprights and perforated vertical rails frame the 19-inch equipment face.
  for (const dz of [-19.92, -15.68]) {
    box(-46.56, 1.98, dz, 0.12, 3.56, 0.12, metal);
    for (let i = 0; i < 13; i++) box(-46.48, 0.48 + i * 0.25, dz, 0.035, 0.055, 0.055, brass);
  }
  box(-46.52, 3.34, -17.8, 0.10, 0.10, 4.0, trim);
  for (const dz of [-19.84, -15.76]) {
    box(-46.72, 1.95, dz, 0.16, 3.55, 0.16, metal);
  }
  for (const y of [0.42, 1.55, 2.05, 2.84, 3.45]) {
    box(-46.71, y, -17.8, 0.15, 0.075, 4.0, trim);
  }
  // Server chassis and its front-facing ETH0 socket.
  box(-47.35, 1.18, -18.8, 1.12, 0.68, 1.9, serverMat);
  box(-46.77, 1.18, -18.8, 0.045, 0.48, 1.72, dark);
  box(-46.72, 1.18, -18.8, 0.06, 0.18, 0.25, socketMat);
  const serverLed = new THREE.MeshStandardMaterial({
    color: 0x26343b, emissive: 0x06110e, emissiveIntensity: 0.2
  });
  addMesh(new THREE.SphereGeometry(0.055, 10, 8),
    serverLed, -46.64, 1.35, -18.48);
  box(-46.68, 1.18, -19.55, 0.07, 0.24, 0.45, gold);
  // Switch chassis and four individual RJ45 ports.
  box(-47.35, 2.55, -16.8, 1.12, 0.56, 1.9, switchMat);
  box(-46.77, 2.55, -16.8, 0.045, 0.4, 1.72, dark);
  const switchLeds = [];
  const switchPortZ = [-17.55, -17.1, -16.65, -16.2];
  for (let i = 0; i < switchPortZ.length; i++) {
    const pz = switchPortZ[i];
    box(-46.72, 2.55, pz, 0.06, 0.18, 0.25, socketMat);
    const led = new THREE.MeshStandardMaterial({
      color: 0x26343b, emissive: 0x06110e, emissiveIntensity: 0.2
    });
    addMesh(new THREE.SphereGeometry(0.045, 8, 6), led,
      -46.63, 2.68, pz - 0.19);
    switchLeds.push(led);
  }
  const rackNameCanvas = document.createElement('canvas');
  rackNameCanvas.width = 768; rackNameCanvas.height = 192;
  const rackNameCtx = rackNameCanvas.getContext('2d');
  rackNameCtx.fillStyle = '#111e28'; rackNameCtx.fillRect(0, 0, 768, 192);
  rackNameCtx.strokeStyle = '#d4a45e'; rackNameCtx.lineWidth = 10; rackNameCtx.strokeRect(10, 10, 748, 172);
  rackNameCtx.fillStyle = '#f5f4e9'; rackNameCtx.font = 'bold 58px sans-serif'; rackNameCtx.textAlign = 'center';
  rackNameCtx.fillText('NETWORK RACK 01', 384, 82);
  rackNameCtx.fillStyle = '#7de0e8'; rackNameCtx.font = 'bold 42px sans-serif';
  rackNameCtx.fillText('機器ラック', 384, 146);
  const rackNameTexture = new THREE.CanvasTexture(rackNameCanvas);
  rackNameTexture.colorSpace = THREE.SRGBColorSpace;
  addMesh(new THREE.PlaneGeometry(2.6, 0.66),
    new THREE.MeshBasicMaterial({ map: rackNameTexture, side: THREE.DoubleSide }),
    -46.43, 3.5, -17.8, Math.PI / 2);

  const serverPlateCanvas = document.createElement('canvas');
  serverPlateCanvas.width = 512;
  serverPlateCanvas.height = 128;
  const serverPlateCtx = serverPlateCanvas.getContext('2d');
  serverPlateCtx.fillStyle = '#162838';
  serverPlateCtx.fillRect(0, 0, 512, 128);
  serverPlateCtx.fillStyle = '#d7f5f8';
  serverPlateCtx.font = 'bold 50px sans-serif';
  serverPlateCtx.textAlign = 'center';
  serverPlateCtx.fillText('サーバー  /  ETH0', 256, 82);
  const serverPlateTexture = new THREE.CanvasTexture(serverPlateCanvas);
  serverPlateTexture.colorSpace = THREE.SRGBColorSpace;
  addMesh(new THREE.PlaneGeometry(1.55, 0.38),
    new THREE.MeshBasicMaterial({ map: serverPlateTexture, side: THREE.DoubleSide }),
    -46.6, 1.7, -18.8, Math.PI / 2);
  const switchPlateCanvas = document.createElement('canvas');
  switchPlateCanvas.width = 512;
  switchPlateCanvas.height = 128;
  const switchPlateCtx = switchPlateCanvas.getContext('2d');
  switchPlateCtx.fillStyle = '#162838';
  switchPlateCtx.fillRect(0, 0, 512, 128);
  switchPlateCtx.fillStyle = '#d7f5f8';
  switchPlateCtx.font = 'bold 58px sans-serif';
  switchPlateCtx.textAlign = 'center';
  switchPlateCtx.fillText('L2スイッチ  /  4 PORTS', 256, 82);
  const switchPlateTexture = new THREE.CanvasTexture(switchPlateCanvas);
  switchPlateTexture.colorSpace = THREE.SRGBColorSpace;
  addMesh(new THREE.PlaneGeometry(1.75, 0.38),
    new THREE.MeshBasicMaterial({ map: switchPlateTexture, side: THREE.DoubleSide }),
    -46.6, 2.95, -16.8, Math.PI / 2);

  // A proper cable-preparation island: timber top, steel frame, drawers and labelled front.
  box(-36.5, 0.39, -23.35, 4.95, 0.78, 2.32, metal);
  box(-36.5, 0.82, -23.35, 5.15, 0.12, 2.48, deskWood);
  box(-36.5, 0.89, -23.35, 4.98, 0.035, 2.32, gold);
  for (const dx of [-38.65, -34.35]) {
    for (const dz of [-24.28, -22.42]) {
      box(dx, 0.40, dz, 0.14, 0.78, 0.14, dark);
    }
    box(dx, 0.55, -22.12, 1.35, 0.25, 0.08, panelMat);
    box(dx, 0.55, -22.06, 0.55, 0.04, 0.025, brass);
  }
  box(-36.5, 0.30, -22.1, 2.6, 0.13, 0.08, dark);
  const cableCoil = new THREE.Group();
  cableCoil.position.set(x - 36.5, 0.96, z - 23.35);
  cableCoil.scale.set(1.22, 1, 1.22);
  group.add(cableCoil);
  for (const [radius, tube] of [[0.34, 0.045], [0.25, 0.04], [0.16, 0.035]]) {
    const loop = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 8, 36),
      new THREE.MeshStandardMaterial({ color: 0xe0a33c, roughness: 0.55 }));
    loop.rotation.x = Math.PI / 2;
    cableCoil.add(loop);
  }
  const cablePlugMat = new THREE.MeshStandardMaterial({ color: 0xd8dce0, metalness: 0.25, roughness: 0.35 });
  for (const side of [-1, 1]) {
    const plug = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.12), cablePlugMat);
    plug.position.set(side * 0.43, 0.02, 0);
    cableCoil.add(plug);
  }
  const cableTagCanvas = document.createElement('canvas');
  cableTagCanvas.width = 512; cableTagCanvas.height = 160;
  const cableTagCtx = cableTagCanvas.getContext('2d');
  cableTagCtx.fillStyle = '#162a35'; cableTagCtx.fillRect(0, 0, 512, 160);
  cableTagCtx.strokeStyle = '#d7b777'; cableTagCtx.lineWidth = 8; cableTagCtx.strokeRect(8, 8, 496, 144);
  cableTagCtx.fillStyle = '#f4e5c4'; cableTagCtx.textAlign = 'center';
  cableTagCtx.font = 'bold 48px sans-serif'; cableTagCtx.fillText('CAT6  /  LAN PATCH', 256, 66);
  cableTagCtx.fillStyle = '#85e2e9'; cableTagCtx.font = 'bold 38px sans-serif'; cableTagCtx.fillText('ケーブルを取る', 256, 122);
  const cableTagTexture = new THREE.CanvasTexture(cableTagCanvas);
  cableTagTexture.colorSpace = THREE.SRGBColorSpace;
  addMesh(new THREE.PlaneGeometry(2.0, 0.62),
    new THREE.MeshBasicMaterial({ map: cableTagTexture, side: THREE.DoubleSide }),
    -36.5, 0.91, -22.08);

  let cableTaken = false;
  let firstEnd = null;
  let link = null;
  let cableVisuals = [];
  const clearCableVisuals = () => {
    for (const visual of cableVisuals) {
      cableAssembly.remove(visual);
      visual.geometry?.dispose();
      if (Array.isArray(visual.material)) visual.material.forEach(mat => mat.dispose());
      else visual.material?.dispose();
    }
    cableVisuals = [];
  };
  const cableAssembly = new THREE.Group();
  group.add(cableAssembly);
  const endpoints = [];
  const serverPortPosition = new THREE.Vector3(x - 46.72, 1.18, z - 18.8);
  const serverEndpoint = {
    kind: 'server', position: serverPortPosition,
    led: serverLed, label: text('network.server.name')
  };
  endpoints.push(serverEndpoint);
  const switchEndpoints = switchPortZ.map((pz, i) => {
    const endpoint = {
      kind: 'switch', port: i + 1,
      position: new THREE.Vector3(x - 46.72, 2.55, z + pz),
      led: switchLeds[i], label: text('network.switch.name')
    };
    endpoints.push(endpoint);
    return endpoint;
  });
  const connected = endpoint => link && (link.a === endpoint || link.b === endpoint);
  const connect = (a, b) => {
    clearCableVisuals();
    const start = a.position.clone().add(new THREE.Vector3(0.14, 0, 0));
    const end = b.position.clone().add(new THREE.Vector3(0.14, 0, 0));
    const mid = start.clone().add(end).multiplyScalar(0.5);
    mid.y = Math.min(start.y, end.y) - 0.32;
    const curve = new THREE.CatmullRomCurve3([
      start,
      new THREE.Vector3(start.x, mid.y, start.z),
      mid,
      new THREE.Vector3(end.x, mid.y, end.z),
      end
    ]);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.035, 8, false),
      new THREE.MeshStandardMaterial({ color: 0xe0a33c, roughness: 0.42, metalness: 0.08 }));
    cableAssembly.add(tube);
    cableVisuals.push(tube);
    const plugMaterial = new THREE.MeshStandardMaterial({ color: 0xcbd3d8, metalness: 0.25, roughness: 0.4 });
    for (const point of [start, end]) {
      const plug = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.13), plugMaterial);
      plug.position.copy(point);
      plug.position.x += 0.07;
      cableAssembly.add(plug);
      cableVisuals.push(plug);
    }
    const pulseMaterial = new THREE.MeshBasicMaterial({ color: 0x8fffe0 });
    for (let i = 0; i < 3; i++) {
      const pulse = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), pulseMaterial);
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

  colliders.push({
    minX: x - 48.5, maxX: x - 46.6,
    minZ: z - 20.1, maxZ: z - 15.5, topY: 3.8
  });
  colliders.push({
    minX: x - 38.2, maxX: x - 34.8,
    minZ: z - 24.5, maxZ: z - 22.2, topY: 0.86
  });

  let elapsed = 0;
  hooks.on('frame', dt => {
    if (!group.visible) return;
    elapsed += dt;
    for (const endpoint of endpoints) {
      const active = !!connected(endpoint);
      const selected = cableTaken && firstEnd === endpoint;
      endpoint.led.color.setHex(active ? 0x48d69a : selected ? 0xf4bd68 : 0x26343b);
      endpoint.led.emissive.setHex(active ? 0x39ff9e : selected ? 0xd58a21 : 0x06110e);
      endpoint.led.emissiveIntensity = active ? 0.85 + Math.sin(elapsed * 5) * 0.22 : selected ? 0.9 : 0.15;
    }
    if (link) {
      for (const pulse of cableVisuals.filter(mesh => mesh.userData.progress !== undefined)) {
        pulse.position.copy(link.curve.getPointAt((pulse.userData.progress + elapsed * 0.24) % 1));
      }
    }
    statusScreen.position.y = 2.62 + Math.sin(elapsed * 0.8) * 0.012;
  });
}
