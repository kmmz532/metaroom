import * as THREE from 'three';
import { roomPoint } from './layout.js';

export function installModularSandbox({ x, z, group, box, material, canvasTexture, exhibit, hooks, colliders, wood, frame, isNearby = () => true }) {
  const room = roomPoint('D');
  const cx = x + room.x;
  const cz = z + room.z;
  const tableY = 0.82;
  const grid = 0.56;
  const colors = [0x65c7d0, 0xf2b45f, 0xb49be8, 0x83bd82, 0xe58c91, 0xd7d9dc];
  const materials = colors.map(color => material(color));

  // Workbench
  box(room.x, 0.34, room.z, 3.9, 0.68, 2.9, wood);
  box(room.x, tableY, room.z, 4.05, 0.16, 3.05, material(0x344b55));
  for (const dx of [-1.72, 1.72]) {
    for (const dz of [-1.22, 1.22]) {
      box(room.x + dx, 0.39, room.z + dz, 0.16, 0.78, 0.16, frame);
    }
  }
  colliders.push({
    minX: cx - 1.95, maxX: cx + 1.95,
    minZ: cz - 1.52, maxZ: cz + 1.52,
    topY: tableY + 0.08
  });

  // Snap grid
  const gridLines = new THREE.Group();
  gridLines.position.set(cx, tableY + 0.085, cz);
  group.add(gridLines);
  const gridMaterial = new THREE.LineBasicMaterial({ color: 0x66818a, transparent: true, opacity: 0.55 });
  const gridPoints = [];
  for (let i = -2; i <= 2; i++) {
    const p = i * grid;
    gridPoints.push(-1.42, 0, p, 1.42, 0, p);
    gridPoints.push(p, 0, -0.86, p, 0, 0.86);
  }
  const gridGeometry = new THREE.BufferGeometry();
  gridGeometry.setAttribute('position', new THREE.Float32BufferAttribute(gridPoints, 3));
  gridLines.add(new THREE.LineSegments(gridGeometry, gridMaterial));

  // Eight independently selectable modules.
  const pieces = [];
  const initial = [
    [-2, -1], [-1, -1], [0, -1], [1, -1],
    [-2, 0], [-1, 0], [0, 0], [1, 0]
  ];
  for (let i = 0; i < initial.length; i++) {
    const piece = new THREE.Group();
    piece.position.set(cx + initial[i][0] * grid, tableY + 0.08, cz + initial[i][1] * grid);
    group.add(piece);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.46), materials[i % materials.length]);
    body.position.y = 0.17;
    body.castShadow = true;
    body.receiveShadow = true;
    piece.add(body);
    const stud = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.08, 12), materials[i % materials.length]);
    stud.position.y = 0.38;
    piece.add(stud);
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.025, 0.48),
      new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.28 }));
    seam.position.y = 0.17;
    piece.add(seam);
    pieces.push({ group: piece, body, stud, gx: initial[i][0], gz: initial[i][1], color: i % materials.length });
  }

  let selected = 0;
  const selection = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.5, 0.55),
    new THREE.MeshBasicMaterial({ color: 0xffdf70, wireframe: true })
  );
  group.add(selection);
  const marker = new THREE.Mesh(
    new THREE.ConeGeometry(0.09, 0.2, 4),
    new THREE.MeshBasicMaterial({ color: 0xffdf70 })
  );
  marker.rotation.x = Math.PI;
  group.add(marker);

  const updateSelection = () => {
    const piece = pieces[selected];
    selection.position.copy(piece.group.position);
    selection.position.y += 0.2;
    marker.position.set(piece.group.position.x, piece.group.position.y + 0.57, piece.group.position.z);
  };
  const occupied = (gx, gz, current) =>
    pieces.some((piece, index) => index !== current && piece.gx === gx && piece.gz === gz);
  const move = (dx, dz) => {
    const piece = pieces[selected];
    const gx = piece.gx + dx;
    const gz = piece.gz + dz;
    if (gx < -2 || gx > 2 || gz < -1 || gz > 1 || occupied(gx, gz, selected)) return;
    piece.gx = gx;
    piece.gz = gz;
    piece.group.position.x = cx + gx * grid;
    piece.group.position.z = cz + gz * grid;
    updateSelection();
  };
  const selectPiece = index => {
    selected = index;
    updateSelection();
  };
  updateSelection();

  // A short instruction is printed on the front of the workbench.
  const instructionTexture = canvasTexture(1024, 128, (ctx, w, h) => {
    ctx.fillStyle = '#20313b';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#75d9e8';
    ctx.lineWidth = 8;
    ctx.strokeRect(5, 5, w - 10, h - 10);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 43px sans-serif';
    ctx.fillText('SELECT: interact with a block   ·   EDIT: use the labelled controls', w / 2, h / 2);
  });
  const instructionBacking = new THREE.Mesh(new THREE.BoxGeometry(3.55, 0.3, 0.06), frame);
  instructionBacking.position.set(cx, 0.48, cz + 1.49);
  group.add(instructionBacking);
  const instruction = new THREE.Mesh(new THREE.PlaneGeometry(3.48, 0.24),
    new THREE.MeshBasicMaterial({ map: instructionTexture }));
  instruction.position.set(cx, 0.48, cz + 1.525);
  group.add(instruction);

  // Larger, labelled controls. Their spacing makes each action easy to approach.
  const controls = [
    ['left', -1.5, 'LEFT', () => move(-1, 0)],
    ['right', -1.0, 'RIGHT', () => move(1, 0)],
    ['back', -0.5, 'BACK', () => move(0, -1)],
    ['front', 0, 'FRONT', () => move(0, 1)],
    ['rotate', 0.5, 'TURN', () => {
      pieces[selected].group.rotation.y += Math.PI / 2;
    }],
    ['color', 1.0, 'COLOR', () => {
      const piece = pieces[selected];
      piece.color = (piece.color + 1) % materials.length;
      piece.body.material = materials[piece.color];
      piece.stud.material = materials[piece.color];
    }],
    ['reset', 1.5, 'RESET', () => {
      pieces.forEach((piece, i) => {
        piece.gx = initial[i][0];
        piece.gz = initial[i][1];
        piece.group.position.set(cx + piece.gx * grid, tableY + 0.08, cz + piece.gz * grid);
        piece.group.rotation.set(0, 0, 0);
        piece.color = i % materials.length;
        piece.body.material = materials[piece.color];
        piece.stud.material = materials[piece.color];
      });
      selected = 0;
      updateSelection();
    }]
  ];
  for (const [id, dx, label, run] of controls) {
    const buttonMaterial = material(id === 'reset' ? 0xe58c91 : 0x75d9e8);
    const button = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.1, 20), buttonMaterial);
    button.position.set(cx + dx, tableY + 0.13, cz + 1.02);
    group.add(button);

    const labelTexture = canvasTexture(256, 96, (ctx, w, h) => {
      ctx.fillStyle = '#20313b';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#75d9e8';
      ctx.lineWidth = 7;
      ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 43px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, w / 2, h / 2);
    });
    const labelPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.43, 0.16),
      new THREE.MeshBasicMaterial({ map: labelTexture }));
    labelPlate.position.set(cx + dx, tableY + 0.23, cz + 1.34);
    group.add(labelPlate);

    exhibit('ai-test-modular-sandbox-' + id, () => ({
      target: { x: cx + dx, z: cz + 1.75 },
      reach: 0.85,
      name: 'Modular Sandbox · ' + label,
      verb: label,
      run
    }));
  }

  // Interact with the front edge of a module to select it directly.
  pieces.forEach((piece, index) => {
    exhibit('ai-test-modular-sandbox-module-' + (index + 1), () => ({
      target: { x: piece.group.position.x, z: piece.group.position.z + 0.25 },
      reach: 2.1,
      name: 'Module ' + (index + 1),
      verb: selected === index ? 'Selected' : 'Select',
      run: () => selectPiece(index)
    }));
  });

  // Creator plaque
  const plaqueTexture = canvasTexture(768, 192, (ctx, w, h) => {
    ctx.fillStyle = '#f4ead5';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#79583e';
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = '#4b3829';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText('CREATED BY', w / 2, 62);
    ctx.font = 'bold 52px sans-serif';
    ctx.fillText('plamo-3.1-prime', w / 2, 132);
  });
  const plaque = new THREE.Group();
  const backing = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.42, 0.06), wood);
  plaque.add(backing);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(1.58, 0.35),
    new THREE.MeshBasicMaterial({ map: plaqueTexture }));
  face.position.z = 0.035;
  plaque.add(face);
  plaque.position.set(cx, 1.55, cz + 1.56);
  group.add(plaque);

  const sandboxPosition = { x: cx, z: cz };
  const sandboxActive = () => group.visible && isNearby(sandboxPosition);
  hooks.on('frame', dt => {
    if (!sandboxActive()) return;
    selection.rotation.y += dt * 0.45;
    marker.position.y = pieces[selected].group.position.y + 0.57 + Math.sin(performance.now() * 0.003) * 0.025;
  }, { active: sandboxActive });
}
