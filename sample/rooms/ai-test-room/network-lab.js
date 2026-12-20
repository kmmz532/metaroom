import * as THREE from 'three';

export function installNetworkLab({ x, z, group, box, material, exhibit, hooks, text, colliders }) {
  const cx = -41, cz = -18;
  const wall = material(0x253747), inner = material(0x354b5c);
  const trim = material(0x53c9d8), dark = material(0x101c29);
  const floor = material(0x56636b), metal = material(0x687987);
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
  // The east wall has a 3.6 m opening aligned with a new doorway in the casino.
  box(-30, 2, -23.4, 0.3, 4, 7.2, wall);
  box(-30, 2, -12.6, 0.3, 4, 7.2, wall);
  for (const dz of [-19.8, -16.2]) {
    box(-30, 1.95, dz, 0.38, 3.9, 0.22, trim);
    box(-30.04, 0.16, dz, 0.52, 0.24, 0.34, gold);
  }
  box(-30, 3.88, -18, 0.42, 0.2, 3.9, gold);
  box(-29.5, 0.055, -18, 1.0, 0.11, 3.6, trim);
  // Wall ribs, illuminated floor guides and suspended light bars.
  for (const dz of [-25.4, -22.6, -13.4, -10.6]) {
    box(-51.78, 1.95, dz, 0.12, 3.55, 0.18, trim);
  }
  for (const dx of [-49.5, -44, -38.5, -33]) {
    box(dx, 0.03, -26.78, 0.08, 0.035, 0.28, trim);
    box(dx, 0.03, -9.22, 0.08, 0.035, 0.28, trim);
  }
  for (const dx of [-47, -41, -35]) {
    box(dx, 3.55, -18, 3.2, 0.07, 0.12, trim);
    const lamp = addMesh(new THREE.BoxGeometry(2.5, 0.045, 0.55),
      new THREE.MeshBasicMaterial({ color: 0xb4f5ff }), dx, 3.42, -18);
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
  signCtx.fillText('NETWORK LAB', 512, 145);
  signCtx.fillStyle = '#83dce6';
  signCtx.font = 'bold 42px sans-serif';
  signCtx.fillText('MISSION 01  /  PHYSICAL LINK', 512, 230);
  const signTexture = new THREE.CanvasTexture(signCanvas);
  signTexture.colorSpace = THREE.SRGBColorSpace;
  addMesh(new THREE.PlaneGeometry(3.5, 1.1),
    new THREE.MeshBasicMaterial({ map: signTexture, side: THREE.DoubleSide }),
    -30.23, 3.02, -22.0, Math.PI / 2);

  // Status screen on the back wall, refreshed whenever the player changes a connection.
  const statusCanvas = document.createElement('canvas');
  statusCanvas.width = 768;
  statusCanvas.height = 256;
  const statusCtx = statusCanvas.getContext('2d');
  const statusTexture = new THREE.CanvasTexture(statusCanvas);
  statusTexture.colorSpace = THREE.SRGBColorSpace;
  const statusScreen = addMesh(new THREE.PlaneGeometry(3.0, 1.0),
    new THREE.MeshBasicMaterial({ map: statusTexture, side: THREE.DoubleSide }),
    -38.2, 2.45, -26.72);
  let statusMessage = text('network.status.ready');
  const refreshStatus = () => {
    statusCtx.fillStyle = '#0b1722';
    statusCtx.fillRect(0, 0, 768, 256);
    statusCtx.strokeStyle = '#4fc6d6';
    statusCtx.lineWidth = 8;
    statusCtx.strokeRect(12, 12, 744, 232);
    statusCtx.textAlign = 'left';
    statusCtx.fillStyle = '#80e4ed';
    statusCtx.font = 'bold 30px sans-serif';
    statusCtx.fillText('NETWORK LAB  /  MISSION 01', 38, 66);
    statusCtx.fillStyle = '#f3f7f8';
    statusCtx.font = 'bold 34px sans-serif';
    statusCtx.fillText(statusMessage, 38, 142, 690);
    statusCtx.fillStyle = '#86a7b5';
    statusCtx.font = '24px sans-serif';
    statusCtx.fillText('SERVER  —  L2 SWITCH  —  CAT6', 38, 204);
    statusTexture.needsUpdate = true;
  };
  const setStatus = message => {
    statusMessage = message;
    refreshStatus();
  };
  refreshStatus();

  // A 19-inch rack with a server and a four-port Layer 2 switch.
  box(-47.55, 1.95, -17.8, 1.5, 3.7, 4.25, dark);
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
  const serverLedMesh = addMesh(new THREE.SphereGeometry(0.055, 10, 8),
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
  const serverPlateCanvas = document.createElement('canvas');
  serverPlateCanvas.width = 512;
  serverPlateCanvas.height = 128;
  const serverPlateCtx = serverPlateCanvas.getContext('2d');
  serverPlateCtx.fillStyle = '#162838';
  serverPlateCtx.fillRect(0, 0, 512, 128);
  serverPlateCtx.fillStyle = '#d7f5f8';
  serverPlateCtx.font = 'bold 58px sans-serif';
  serverPlateCtx.textAlign = 'center';
  serverPlateCtx.fillText('SERVER  /  ETH0', 256, 82);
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
  switchPlateCtx.fillText('L2 SWITCH  /  4 PORTS', 256, 82);
  const switchPlateTexture = new THREE.CanvasTexture(switchPlateCanvas);
  switchPlateTexture.colorSpace = THREE.SRGBColorSpace;
  addMesh(new THREE.PlaneGeometry(1.75, 0.38),
    new THREE.MeshBasicMaterial({ map: switchPlateTexture, side: THREE.DoubleSide }),
    -46.6, 2.95, -16.8, Math.PI / 2);

  // A small workbench holds the first CAT6 patch cable as a visible coiled prop.
  box(-36.5, 0.36, -23.35, 3.2, 0.72, 2.0, metal);
  box(-36.5, 0.75, -23.35, 3.35, 0.08, 2.15, gold);
  for (const dx of [-37.75, -35.25]) {
    for (const dz of [-24.05, -22.65]) {
      box(dx, 0.38, dz, 0.12, 0.72, 0.12, dark);
    }
  }
  const cableCoil = new THREE.Group();
  cableCoil.position.set(x - 36.5, 0.82, z - 23.35);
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
    statusScreen.position.y = 2.45 + Math.sin(elapsed * 0.8) * 0.012;
  });
}
