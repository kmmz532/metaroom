import * as THREE from 'three';
import { roomPoint } from './layout.js';

export function installModularSandbox({ x, z, group, box, material, canvasTexture, exhibit, hooks, colliders, wood, frame }) {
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

  // Eight independent modules. Each module can be selected, moved and recoloured.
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

  const selection = new THREE.Mesh(
    new THREE.BoxGeometry(0.54, 0.48, 0.54),
    new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true })
  );
  group.add(selection);
  let selected = 0;
  const updateSelection = () => {
    const piece = pieces[selected];
    selection.position.copy(piece.group.position);
    selection.position.y += 0.2;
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
  const selectNext = () => {
    selected = (selected + 1) % pieces.length;
    updateSelection();
  };
  updateSelection();

  // Compact control strip at the front of the workbench.
  const controls = [
    ['select', -1.4, 'Select', selectNext],
    ['left', -1.0, '←', () => move(-1, 0)],
    ['right', -0.6, '→', () => move(1, 0)],
    ['back', -0.2, '↑', () => move(0, -1)],
    ['forward', 0.2, '↓', () => move(0, 1)],
    ['rotate', 0.6, 'Rotate', () => {
      pieces[selected].group.rotation.y += Math.PI / 2;
    }],
    ['color', 1.0, 'Color', () => {
      const piece = pieces[selected];
      piece.color = (piece.color + 1) % materials.length;
      piece.body.material = materials[piece.color];
      piece.stud.material = materials[piece.color];
    }],
    ['reset', 1.4, 'Reset', () => {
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
    const buttonMaterial = material(id === 'reset' ? 0xe58c91 : id === 'select' ? 0xf2b45f : 0x75d9e8);
    const button = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.09, 20), buttonMaterial);
    button.position.set(cx + dx, tableY + 0.125, cz + 1.27);
    group.add(button);
    exhibit('ai-test-modular-sandbox-' + id, () => ({
      target: { x: cx + dx, z: cz + 1.75 },
      reach: 0.85,
      name: 'Modular Sandbox · ' + label,
      verb: label,
      run
    }));
  }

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
  plaque.position.set(cx, 1.13, cz + 1.56);
  group.add(plaque);

  hooks.on('frame', dt => {
    if (!group.visible) return;
    selection.rotation.y += dt * 0.45;
  });
}
