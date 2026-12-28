import * as THREE from 'three';

export function installScienceExhibits({ x, z, group, box, material, exhibit, hooks, text, frame, trim, display, sculpture, colliders, credit, shared, isNearby = () => true }) {
  // A passive diffraction wall: overlapping coloured shadows suggest an optical bench.
  // All pieces are fixed against the north wall, outside the circulation area.
  const spectrum = [0x627cff, 0x60caff, 0x6de4b2, 0xf5dc75, 0xf49b69, 0xe47ab8];
  box(0, 1.65, -41.86, 5.2, 2.1, 0.12, frame);
  const diffraction = new THREE.Group();
  diffraction.position.set(x, 1.65, z - 41.77);
  group.add(diffraction);
  const paneGeometry = new THREE.PlaneGeometry(0.72, 1.65);
  for (let i = 0; i < spectrum.length; i++) {
    const pane = new THREE.Mesh(paneGeometry, new THREE.MeshBasicMaterial({
      color: spectrum[i], transparent: true, opacity: 0.65,
      depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending
    }));
    pane.position.set((i - 2.5) * 0.68, 0, i * 0.008);
    pane.rotation.z = (i - 2.5) * 0.13;
    diffraction.add(pane);
  }
  colliders.push({ minX: x - 2.6, maxX: x + 2.6, minZ: z - 42, maxZ: z - 41.7, topY: 2.7 });
  // Visitors can reshape the optical artwork independently of the resonance mode.
  let opticalMode = 0;
  const opticalTarget = { x, z: z - 40.65 };
  const applyOptics = mode => {
    opticalMode = mode;
    diffraction.children.forEach((pane, i) => {
      const offset = i - 2.5;
      pane.position.x = offset * [0.68, 0.32, 0.48][opticalMode];
      pane.rotation.z = offset * [0.13, -0.22, 0.36][opticalMode];
    });
  };
  exhibit('ai-test-optics', () => ({
    target: opticalTarget, reach: 1.4, name: text('optics', { mode: text('optics.' + (opticalMode + 1)) }), verb: text('optics.verb'),
    run: () => shared ? shared.cycle('science', 'optics') : applyOptics((opticalMode + 1) % 3)
  }));
  // A kinetic pendulum exhibit uses a small-angle model, not a physics engine.
  // Its wall-side footprint leaves the central aisle and exit clear.
  const pendulumX = -4.4, pendulumZ = 2.4;
  box(pendulumX, 0.08, pendulumZ, 2.2, 0.16, 0.85, frame);
  box(pendulumX - 0.98, 1.35, pendulumZ, 0.12, 2.5, 0.12, trim);
  box(pendulumX + 0.98, 1.35, pendulumZ, 0.12, 2.5, 0.12, trim);
  box(pendulumX, 2.6, pendulumZ, 2.1, 0.12, 0.12, trim);
  const pendulums = [0.8, 1.2, 1.6].map((length, i) => {
    const pivot = new THREE.Group();
    pivot.position.set(x + pendulumX + (i - 1) * 0.62, 2.54, z + pendulumZ);
    group.add(pivot);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, length, 8), trim);
    rod.position.y = -length / 2;
    pivot.add(rod);
    const bob = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), material(spectrum[i * 2]));
    bob.position.y = -length;
    pivot.add(bob);
    return { pivot, length };
  });
  colliders.push({ minX: x + pendulumX - 1.1, maxX: x + pendulumX + 1.1,
    minZ: z + pendulumZ - 0.65, maxZ: z + pendulumZ + 0.65, topY: 0.16 });
  // Alternate between equal-angle release and a phase-offset choreography.
  // The latter starts each pendulum at a different point in its own cycle.
  let pendulumTime = 0;
  let pendulumRunning = false;
  let pendulumMode = 0;
  const releasePendulums = () => {
    pendulumTime = 0;
    pendulumRunning = true;
    pendulums.forEach(({ pivot }, i) => {
      pivot.rotation.x = 0.28 * Math.cos(pendulumMode * i * Math.PI / 2);
    });
  };
  const modeTarget = { x: x + pendulumX + 1.35, z: z + pendulumZ + 1.4 };
  box(pendulumX + 0.65, 1.15, pendulumZ + 0.42, 0.35, 0.22, 0.08, frame);
  const pendulumLamp = new THREE.MeshBasicMaterial({ color: 0x75d9e8 });
  box(pendulumX + 0.65, 1.15, pendulumZ + 0.48, 0.24, 0.13, 0.04, pendulumLamp);
  exhibit('ai-test-pendulum-phase', () => ({
    target: modeTarget, reach: 0.65,
    name: text('pendulumPhase', { mode: text('pendulumPhase.' + (pendulumMode + 1)) }),
    verb: text('pendulumPhase.verb'),
    run: () => {
      if (shared) { shared.toggle('science', 'pendulumPhase'); return; }
      pendulumMode = 1 - pendulumMode;
      pendulumLamp.color.setHex(pendulumMode ? 0xf5bd68 : 0x75d9e8);
      releasePendulums();
    }
  }));
  exhibit('ai-test-pendulums', () => ({
    target: { x: x + pendulumX + 1.35, z: z + pendulumZ },
    reach: 1.2, name: text('pendulums'), verb: text('pendulums.verb'),
    run: releasePendulums
  }));
  hooks.on('frame', rawDt => {
    const dt = Math.min(rawDt, 0.05);
    if (!group.visible || !pendulumRunning) return;
    pendulumTime += dt;
    const amplitude = 0.28 * Math.exp(-pendulumTime / 18);
    pendulums.forEach(({ pivot, length }, i) => {
      pivot.rotation.x = amplitude * Math.cos(Math.sqrt(9.81 / length) * pendulumTime + pendulumMode * i * Math.PI / 2);
    });
    if (amplitude < 0.005) {
      pendulumRunning = false;
      for (const { pivot } of pendulums) pivot.rotation.x = 0;
    }
  }, { active: () => group.visible && pendulumRunning });
  // A wall-mounted standing-wave exhibit compares the first three harmonics.
  const waveX = 4.4, waveZ = 5.78;
  box(waveX, 1.65, waveZ, 2.5, 1.45, 0.12, frame);
  const wavePoints = new Float32Array(65 * 3);
  const waveGeometry = new THREE.BufferGeometry();
  waveGeometry.setAttribute('position', new THREE.BufferAttribute(wavePoints, 3));
  const wave = new THREE.Line(waveGeometry, new THREE.LineBasicMaterial({ color: 0x75d9e8 }));
  wave.position.set(x + waveX, 1.65, z + waveZ - 0.08);
  wave.frustumCulled = false;
  group.add(wave);
  let harmonic = 1, waveTime = 0;
  let wavePaused = false;
  // Fixed nodes remain visible even when the entire string crosses equilibrium.
  const nodeGeometry = new THREE.SphereGeometry(0.035, 12, 8);
  const nodeMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const waveNodes = Array.from({ length: 4 }, () => {
    const marker = new THREE.Mesh(nodeGeometry, nodeMaterial);
    marker.position.z = 0;
    wave.add(marker);
    return marker;
  });
  const updateWaveNodes = () => {
    waveNodes.forEach((marker, i) => {
      marker.visible = i <= harmonic;
      if (marker.visible) marker.position.x = (i / harmonic - 0.5) * 2.2;
    });
  };
  const updateWave = () => {
    for (let i = 0; i <= 64; i++) {
      const u = i / 64;
      wavePoints[i * 3] = (u - 0.5) * 2.2;
      wavePoints[i * 3 + 1] = 0.48 * Math.sin(Math.PI * harmonic * u) * Math.cos(harmonic * waveTime * 2);
    }
    waveGeometry.attributes.position.needsUpdate = true;
  };
  updateWave();
  updateWaveNodes();
  exhibit('ai-test-standing-wave', () => ({
    target: { x: x + waveX, z: z + 4.6 }, reach: 1.2,
    name: text('wave', { harmonic }), verb: text('wave.verb'),
    run: () => {
      if (shared) { shared.cycle('science', 'harmonic'); return; }
      harmonic = harmonic % 3 + 1;
      mode = harmonic - 1;
      waveTime = 0;
      updateWave();
      updateWaveNodes();
      applyResonance();
    }
  }));
  // A visible wall-side control makes the observation action discoverable.
  const observationX = waveX - 1.7;
  const observationLamp = new THREE.MeshBasicMaterial({ color: 0x75d9e8 });
  box(observationX, 1.25, waveZ, 0.48, 0.38, 0.12, frame);
  box(observationX, 1.25, waveZ - 0.08, 0.32, 0.22, 0.06, observationLamp);
  for (const offset of [-0.055, 0.055]) {
    box(observationX + offset, 1.25, waveZ - 0.12, 0.045, 0.13, 0.025, frame);
  }
  exhibit('ai-test-wave-observation', () => ({
    target: { x: x + observationX, z: z + 4.6 }, reach: 0.9,
    name: text(wavePaused ? 'waveView.frozen' : 'waveView.running'), verb: text(wavePaused ? 'waveView.resume' : 'waveView.freeze'),
    run: () => {
      if (shared) { shared.toggle('science', 'wavePaused'); return; }
      wavePaused = !wavePaused;
      observationLamp.color.setHex(wavePaused ? 0xf5bd68 : 0x75d9e8);
    }
  }));
  const wavePosition = { x: x + waveX, z: z + waveZ };
  const waveActive = () => group.visible && !wavePaused && isNearby(wavePosition);
  hooks.on('frame', rawDt => {
    const dt = Math.min(rawDt, 0.05);
    if (!waveActive()) return;
    waveTime = (waveTime + dt) % Math.PI;
    updateWave();
  }, { active: waveActive });
  // A mechanical drawing exhibit traces two perpendicular oscillations.
  // Mounted on the west wall, it does not occupy the walking surface.
  const drawingZ = 0;
  box(-5.84, 1.65, drawingZ, 0.12, 1.8, 2.1, frame);
  const drawingPoints = new Float32Array(257 * 3);
  const drawingGeometry = new THREE.BufferGeometry();
  drawingGeometry.setAttribute('position', new THREE.BufferAttribute(drawingPoints, 3));
  const drawing = new THREE.Line(drawingGeometry, new THREE.LineBasicMaterial({ color: 0xf5dc75 }));
  drawing.position.set(x - 5.75, 1.65, z + drawingZ);
  drawing.frustumCulled = false;
  group.add(drawing);
  const ratios = [[1, 1], [2, 3], [3, 4], [5, 4]];
  let drawingMode = 0, drawingPhase = 0;
  const updateDrawing = () => {
    const [a, b] = ratios[drawingMode];
    for (let i = 0; i <= 256; i++) {
      const angle = i / 256 * Math.PI * 2;
      drawingPoints[i * 3 + 1] = 0.72 * Math.sin(a * angle + drawingPhase);
      drawingPoints[i * 3 + 2] = 0.9 * Math.sin(b * angle);
    }
    drawingGeometry.attributes.position.needsUpdate = true;
  };
  updateDrawing();
  exhibit('ai-test-harmonograph', () => ({
    target: { x: x - 4.65, z: z + drawingZ }, reach: 1.1,
    name: text('harmonograph', { ratio: ratios[drawingMode].join(':') }), verb: text(drawingHeld ? 'harmonograph.phase' : 'harmonograph.ratio'),
    run: () => {
      if (drawingHeld) {
        drawingPhase = (drawingPhase + Math.PI / 8) % (Math.PI * 2);
        updateDrawing();
        return;
      }
      if (shared) { shared.cycle('science', 'harmonograph'); return; }
      drawingMode = (drawingMode + 1) % ratios.length;
      drawingPhase = 0;
      updateDrawing();
    }
  }));
  const drawingPosition = { x: x - 5.75, z: z + drawingZ };
  const drawingActive = () => group.visible && !drawingHeld && isNearby(drawingPosition);
  hooks.on('frame', rawDt => {
    const dt = Math.min(rawDt, 0.05);
    if (!drawingActive()) return;
    drawingPhase = (drawingPhase + dt * 0.35) % (Math.PI * 2);
    updateDrawing();
  }, { active: drawingActive });
  // A moire artwork lets visitors rotate one grating against another.
  // Both layers are mounted on the east wall, clear of the workstations.
  box(5.84, 1.65, 1.2, 0.12, 1.8, 2.1, frame);
  const gratingPoints = [];
  const radius = 0.78;
  for (let i = -19; i <= 19; i++) {
    const u = i * 0.04;
    const v = Math.sqrt(radius * radius - u * u);
    gratingPoints.push(0, -v, u, 0, v, u);
  }
  const gratingGeometry = new THREE.BufferGeometry();
  gratingGeometry.setAttribute('position', new THREE.Float32BufferAttribute(gratingPoints, 3));
  const gratingMaterial = new THREE.LineBasicMaterial({ color: 0x9edce8 });
  const fixedGrating = new THREE.LineSegments(gratingGeometry, gratingMaterial);
  fixedGrating.position.set(x + 5.75, 1.65, z + 1.2);
  group.add(fixedGrating);
  const rotatingGrating = new THREE.LineSegments(gratingGeometry, gratingMaterial);
  rotatingGrating.position.copy(fixedGrating.position);
  rotatingGrating.position.x -= 0.012;
  group.add(rotatingGrating);
  const gratingAngles = [0, 3, 6, 12, 24];
  let gratingMode = 0;
  exhibit('ai-test-moire', () => ({
    target: { x: x + 4.65, z: z + 1.2 }, reach: 1.1,
    name: text('moire', { angle: gratingAngles[gratingMode] }), verb: text('moire.verb'),
    run: () => {
      if (shared) { shared.cycle('science', 'moire'); return; }
      gratingMode = (gratingMode + 1) % gratingAngles.length;
      rotatingGrating.rotation.x = gratingAngles[gratingMode] * Math.PI / 180;
    }
  }));
  // A magnetic field atlas visualizes the direction of a pair of ideal dipoles.
  // The panel occupies the north-east wall segment beside the spectrum wall.
  const fieldX = 4.15, fieldZ = -5.78;
  box(fieldX, 1.75, fieldZ, 2.3, 1.5, 0.12, frame);
  const fieldPositions = new Float32Array(15 * 9 * 6);
  const fieldGeometry = new THREE.BufferGeometry();
  fieldGeometry.setAttribute('position', new THREE.BufferAttribute(fieldPositions, 3));
  const fieldLines = new THREE.LineSegments(fieldGeometry,
    new THREE.LineBasicMaterial({ color: 0x9edce8 }));
  fieldLines.position.set(x + fieldX, 1.75, z + fieldZ + 0.08);
  fieldLines.frustumCulled = false;
  group.add(fieldLines);
  let fieldReversed = false;
  const updateField = () => {
    let offset = 0;
    for (let row = -4; row <= 4; row++) {
      for (let col = -7; col <= 7; col++) {
        const u = col * 0.14, v = row * 0.14;
        let bx = 0, by = 0;
        for (const side of [-1, 1]) {
          const dx = u - side * 0.42;
          const r2 = dx * dx + v * v + 0.025;
          const strength = side === 1 && fieldReversed ? -1 : 1;
          const scale = strength / Math.pow(r2, 2.5);
          bx += scale * (3 * dx * dx - r2);
          by += scale * 3 * dx * v;
        }
        const length = Math.hypot(bx, by) || 1;
        const du = 0.052 * bx / length, dv = 0.052 * by / length;
        fieldPositions.set([u - du, v - dv, 0, u + du, v + dv, 0], offset);
        offset += 6;
      }
    }
    fieldGeometry.attributes.position.needsUpdate = true;
  };
  updateField();
  exhibit('ai-test-field-atlas', () => ({
    target: { x: x + fieldX, z: z - 4.65 }, reach: 1.1,
    name: text(fieldReversed ? 'field.opposed' : 'field.aligned'),
    verb: text('field.verb'),
    run: () => shared ? shared.toggle('science', 'fieldReversed') : (fieldReversed = !fieldReversed, updateField())
  }));
  // A perspective relief demonstrates how a projection changes with viewing angle.
  // The shallow north-west panel leaves the floor and workstations unchanged.
  const reliefX = -4.15;
  box(reliefX, 1.75, -5.86, 2.3, 1.5, 0.12, frame);
  const relief = new THREE.Group();
  relief.position.set(x + reliefX, 1.75, z - 5.30);
  group.add(relief);
  const reliefGeometry = new THREE.BufferGeometry();
  const reliefPoints = [];
  for (let i = 0; i < 3; i++) {
    const r = 0.22 + i * 0.19;
    const depth = (i - 1) * 0.16;
    for (let j = 0; j < 6; j++) {
      const a = j * Math.PI / 3, b = (j + 1) * Math.PI / 3;
      reliefPoints.push(r * Math.cos(a), r * Math.sin(a), depth,
        r * Math.cos(b), r * Math.sin(b), depth);
      if (i < 2) {
        reliefPoints.push(r * Math.cos(a), r * Math.sin(a), depth,
          (r + 0.19) * Math.cos(a), (r + 0.19) * Math.sin(a), depth + 0.16);
      }
    }
  }
  reliefGeometry.setAttribute('position', new THREE.Float32BufferAttribute(reliefPoints, 3));
  relief.add(new THREE.LineSegments(reliefGeometry, new THREE.LineBasicMaterial({ color: 0xf5dc75 })));
  const reliefAngles = [0, 25, -25];
  let reliefMode = 0;
  const applyRelief = mode => {
    reliefMode = mode;
    relief.rotation.y = reliefAngles[reliefMode] * Math.PI / 180;
  };
  exhibit('ai-test-perspective-relief', () => ({
    target: { x: x + reliefX, z: z - 4.65 }, reach: 1.1,
    name: text('relief', { angle: reliefAngles[reliefMode] }), verb: text('relief.verb'),
    run: () => shared ? shared.cycle('science', 'relief') : applyRelief((reliefMode + 1) % reliefAngles.length)
  }));
  // A phase portrait turns the existing harmonograph into a visitor-controlled
  // drawing: freeze the motion and advance its phase in deliberate steps.
  let drawingHeld = false;
  const phaseControlZ = drawingZ + 1.45;
  const phaseLamp = new THREE.MeshBasicMaterial({ color: 0x75d9e8 });
  box(-5.84, 1.25, phaseControlZ, 0.12, 0.38, 0.48, frame);
  box(-5.75, 1.25, phaseControlZ, 0.06, 0.22, 0.32, phaseLamp);
  const applyDrawingHeld = held => {
    drawingHeld = held;
    phaseLamp.color.setHex(drawingHeld ? 0xf5bd68 : 0x75d9e8);
  };
  shared?.bind('science', state => {
    applyOptics(state.optics);
    fieldReversed = state.fieldReversed; updateField();
    applyRelief(state.relief);
    applyDrawingHeld(state.drawingHeld);
  });
  exhibit('ai-test-drawing-hold', () => ({
    target: { x: x - 4.65, z: z + phaseControlZ }, reach: 0.65,
    name: text(drawingHeld ? 'drawing.held' : 'drawing.moving'),
    verb: text(drawingHeld ? 'drawing.resume' : 'drawing.hold'),
    run: () => shared ? shared.toggle('science', 'drawingHeld') : applyDrawingHeld(!drawingHeld)
  }));
  // A discrete-time motion sculpture: equally spaced samples of a rotating
  // wheel can appear to move forwards, stand still, or move backwards.
  // No flashing lights: only the orientation of the sampled wheel changes.
  const aliasX = 17.84, aliasZ = 3.65;
  box(aliasX, 1.65, aliasZ, 0.12, 1.55, 1.55, frame);
  const aliasWheel = new THREE.Group();
  aliasWheel.position.set(x + aliasX - 0.10, 1.65, z + aliasZ);
  group.add(aliasWheel);
  const aliasPoints = [];
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    aliasPoints.push(0, 0.14 * Math.cos(angle), 0.14 * Math.sin(angle),
      0, 0.59 * Math.cos(angle), 0.59 * Math.sin(angle));
  }
  const aliasGeometry = new THREE.BufferGeometry();
  aliasGeometry.setAttribute('position', new THREE.Float32BufferAttribute(aliasPoints, 3));
  aliasWheel.add(new THREE.LineSegments(aliasGeometry,
    new THREE.LineBasicMaterial({ color: 0xf5dc75 })));
  const aliasSteps = [Math.PI / 6, Math.PI / 4, Math.PI / 3];
  // Compare the sampled motion with a continuously rotating reference spoke.
  const aliasReference = new THREE.Group();
  aliasReference.position.copy(aliasWheel.position);
  aliasReference.position.x -= 0.015;
  group.add(aliasReference);
  const referenceGeometry = new THREE.BufferGeometry();
  referenceGeometry.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0.63, 0, 0, 0.71, 0
  ], 3));
  aliasReference.add(new THREE.LineSegments(referenceGeometry,
    new THREE.LineBasicMaterial({ color: 0x75d9e8 })));
  let aliasMode = 0, aliasTime = 0, aliasAngle = 0;
  exhibit('ai-test-motion-aliasing', () => ({
    target: { x: x + 16.65, z: z + aliasZ }, reach: 0.85,
    name: text('wheel', { mode: text('wheel.' + (aliasMode + 1)) }), verb: text('wheel.verb'),
    run: () => {
      if (shared) { shared.cycle('science', 'alias'); return; }
      aliasMode = (aliasMode + 1) % aliasSteps.length;
      aliasTime = 0;
      aliasAngle = 0;
      aliasWheel.rotation.x = 0;
      aliasReference.rotation.x = 0;
    }
  }));
  const aliasPosition = { x: x + aliasX, z: z + aliasZ };
  const aliasActive = () => group.visible && isNearby(aliasPosition);
  hooks.on('frame', rawDt => {
    const dt = Math.min(rawDt, 0.05);
    if (!aliasActive()) return;
    aliasReference.rotation.x = (aliasReference.rotation.x + dt * aliasSteps[aliasMode] / 0.18) % (Math.PI * 2);
    aliasTime += dt;
    const steps = Math.floor(aliasTime / 0.18);
    if (!steps) return;
    aliasTime -= steps * 0.18;
    aliasAngle = (aliasAngle + steps * aliasSteps[aliasMode]) % (Math.PI * 2);
    aliasWheel.rotation.x = aliasAngle;
  }, { active: aliasActive });
  // A cellular automaton tapestry grows a pattern from a single seed.
  // The south-west wall is clear of the entrance and central circulation.
  const tapestryX = -4.35, tapestryZ = 5.78;
  box(tapestryX, 1.65, tapestryZ, 2.5, 1.5, 0.12, frame);
  const tapestryRules = [30, 90, 110];
  let tapestryMode = 0;
  const tapestryWidth = 31, tapestryHeight = 15, cell = 0.073;
  const tapestryPoints = new Float32Array(tapestryWidth * tapestryHeight * 6);
  const tapestryGeometry = new THREE.BufferGeometry();
  tapestryGeometry.setAttribute('position', new THREE.BufferAttribute(tapestryPoints, 3));
  const tapestry = new THREE.LineSegments(tapestryGeometry,
    new THREE.LineBasicMaterial({ color: 0x9edce8 }));
  tapestry.position.set(x + tapestryX, 1.65, z + tapestryZ - 0.08);
  tapestry.frustumCulled = false;
  group.add(tapestry);
  const updateTapestry = () => {
    let row = new Uint8Array(tapestryWidth);
    row[Math.floor(tapestryWidth / 2)] = 1;
    let count = 0;
    for (let j = 0; j < tapestryHeight; j++) {
      for (let i = 0; i < tapestryWidth; i++) {
        if (!row[i]) continue;
        const u = (i - (tapestryWidth - 1) / 2) * cell;
        const v = ((tapestryHeight - 1) / 2 - j) * cell;
        tapestryPoints.set([u - cell * 0.38, v, 0, u + cell * 0.38, v, 0], count * 6);
        count++;
      }
      const next = new Uint8Array(tapestryWidth);
      for (let i = 0; i < tapestryWidth; i++) {
        const neighborhood = ((row[i - 1] || 0) << 2) | (row[i] << 1) | (row[i + 1] || 0);
        next[i] = (tapestryRules[tapestryMode] >> neighborhood) & 1;
      }
      row = next;
    }
    tapestryGeometry.setDrawRange(0, count * 2);
    tapestryGeometry.attributes.position.needsUpdate = true;
  };
  updateTapestry();
  exhibit('ai-test-cellular-tapestry', () => ({
    target: { x: x + tapestryX, z: z + 4.65 }, reach: 1.0,
    name: text('tapestry', { rule: tapestryRules[tapestryMode] }),
    verb: text('tapestry.verb'),
    run: () => {
      if (shared) { shared.cycle('science', 'tapestry'); return; }
      tapestryMode = (tapestryMode + 1) % tapestryRules.length;
      updateTapestry();
    }
  }));
  // A visitor can tune the sculpture's orbit without a score or a goal.
  const orbit = new THREE.Group();
  orbit.position.copy(sculpture.position);
  group.add(orbit);
  const ringMaterial = new THREE.MeshBasicMaterial({ color: 0x75d9e8 });
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.9 + i * 0.14, 0.018, 8, 48), ringMaterial);
    ring.rotation.set(i * Math.PI / 3, i * Math.PI / 4, 0);
    orbit.add(ring);
  }
  const modes = [0x75d9e8, 0xf5bd68, 0xc4a5ff];
  let mode = 0;
  // The sculpture and standing wave share a resonance setting: the harmonic
  // determines the orbit speed and the sculpture's colour identifies the mode.
  const applyResonance = () => {
    const color = modes[mode];
    ringMaterial.color.setHex(color);
    display.color.setHex(color);
    sculpture.material.color.setHex(color);
    wave.material.color.setHex(color);
  };
  const target = { x, z: z + 1.15 };
  exhibit('ai-test-resonance', () => ({
    target, reach: 1.5, name: text('resonance', { harmonic }), verb: text('resonance.verb'),
    run: () => {
      if (shared) { shared.cycle('science', 'harmonic'); return; }
      mode = (mode + 1) % modes.length;
      harmonic = mode + 1;
      waveTime = 0;
      updateWave();
      updateWaveNodes();
      applyResonance();
    }
  }));
  applyResonance();
  const orbitPosition = { x: sculpture.position.x, z: sculpture.position.z };
  const orbitActive = () => group.visible && isNearby(orbitPosition);
  hooks.on('frame', rawDt => {
    const dt = Math.min(rawDt, 0.05);
    if (!orbitActive()) return;
    orbit.rotation.y += dt * (0.25 + mode * 0.35);
    orbit.rotation.x += dt * 0.12;
  }, { active: orbitActive });
  // Remaining simple science state, applied only when it actually changes so
  // unrelated shared updates do not restart animations.
  shared?.bind('science', state => {
    const phase = state.pendulumPhase ? 1 : 0;
    if (pendulumMode !== phase) {
      pendulumMode = phase;
      pendulumLamp.color.setHex(pendulumMode ? 0xf5bd68 : 0x75d9e8);
      releasePendulums();
    }
    if (mode !== state.harmonic) {
      mode = state.harmonic;
      harmonic = mode + 1;
      waveTime = 0;
      updateWave();
      updateWaveNodes();
      applyResonance();
    }
    if (wavePaused !== state.wavePaused) {
      wavePaused = state.wavePaused;
      observationLamp.color.setHex(wavePaused ? 0xf5bd68 : 0x75d9e8);
    }
    if (drawingMode !== state.harmonograph) {
      drawingMode = state.harmonograph;
      drawingPhase = 0;
      updateDrawing();
    }
    if (gratingMode !== state.moire) {
      gratingMode = state.moire;
      rotatingGrating.rotation.x = gratingAngles[gratingMode] * Math.PI / 180;
    }
    if (aliasMode !== state.alias) {
      aliasMode = state.alias;
      aliasTime = 0;
      aliasAngle = 0;
      aliasWheel.rotation.x = 0;
      aliasReference.rotation.x = 0;
    }
    if (tapestryMode !== state.tapestry) {
      tapestryMode = state.tapestry;
      updateTapestry();
    }
  });
  credit(0, 0.82, -41.78);
  credit(pendulumX, 2.76, pendulumZ + 0.07);
  credit(waveX, 0.78, waveZ - 0.09, Math.PI);
  credit(-5.75, 0.62, drawingZ, Math.PI / 2);
  credit(5.75, 0.62, 1.2, -Math.PI / 2);
  credit(fieldX, 0.85, fieldZ + 0.09);
  credit(reliefX, 0.85, -5.77);
  credit(aliasX - 0.1, 0.55, aliasZ, -Math.PI / 2);
  credit(tapestryX, 0.55, tapestryZ - 0.1, Math.PI);
}
