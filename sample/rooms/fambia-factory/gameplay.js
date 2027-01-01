import * as THREE from 'three';
import { createFactoryLayout, placeFactoryMachine, connectFactoryConveyor } from './layout.js';
import {
  collectIngot,
  collectPlate,
  createFactoryState,
  getMachineRecipeStatus,
  loadMachineInputFromInventory,
  deliverOreToFurnace,
  loadOreOntoConveyor,
  mineOre,
  startPressing,
  startSmelting,
  tickFactoryMachines,
  transferMachineOutput
} from './state.js';

const box = (parent, material, x, y, z, w, h, d, bevel = 0) => {
  const geometry = bevel
    ? new THREE.BoxGeometry(w, h, d, 1, 1, 1)
    : new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
};

export function installFambiaFactoryGameplay({ group, context, origin }) {
  const { hooks, t, invalidate = () => {} } = context;
  const { showToast } = context.ui;
  const portal = () => context.plugin('portal', { optional: true });
  const active = () => portal()?.room() === 'fambia-factory';
  const material = (color, options = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.72, ...options });
  const steel = material(0x56636a, { metalness: 0.55, roughness: 0.38 });
  const dark = material(0x20282c, { metalness: 0.35 });
  const trim = material(0xb6c1c5, { metalness: 0.65, roughness: 0.3 });
  const hazard = material(0xe7ae28);
  const oreMaterial = material(0x8c7760, { roughness: 0.95 });
  const oreVein = material(0xc78b4b, { metalness: 0.35, roughness: 0.45 });
  const glow = material(0xff9b38, { emissive: 0xff5b12, emissiveIntensity: 1.5 });
  const colliders = [];
  const factoryDefinitions = context.plugin('fambia-factory', { optional: true })?.getDefinitions?.();
  const state = createFactoryState(factoryDefinitions);
  const { inventory, furnace, press } = state;
  // The starter installation is expressed on a grid; future placement tools can move these definitions.
  const layout = createFactoryLayout();
  placeFactoryMachine(layout, 'ore-outcrop', 'ore-outcrop', { x: 4, z: 4 }, { width: 2, depth: 2 });
  placeFactoryMachine(layout, 'ore-loader', 'ore-loader', { x: 4, z: 8 });
  placeFactoryMachine(layout, 'furnace', 'furnace', { x: 10, z: 4 }, { width: 2, depth: 2 });
  placeFactoryMachine(layout, 'press', 'press', { x: 16, z: 4 }, { width: 2, depth: 2 });
  const factoryRoute = connectFactoryConveyor(layout, 'ore-to-furnace',
    { machine: 'ore-loader', port: { x: 5, z: 8 } },
    { machine: 'furnace', port: { x: 8, z: 4 } });
  const ingotRoute = connectFactoryConveyor(layout, 'furnace-to-press',
    { machine: 'furnace', port: { x: 12, z: 4 } },
    { machine: 'press', port: { x: 14, z: 4 } });
  const conveyorPath = factoryRoute?.path ?? [{ x: 5, z: 8 }, { x: 6, z: 8 }, { x: 7, z: 8 }, { x: 8, z: 8 }, { x: 8, z: 7 }, { x: 8, z: 6 }, { x: 8, z: 5 }, { x: 8, z: 4 }];
  const ingotPath = (ingotRoute?.path ?? [{ x: 12, z: 4 }, { x: 13, z: 4 }, { x: 14, z: 4 }])
    .map(cell => new THREE.Vector3(origin.x + cell.x, 0.82, origin.z + cell.z));
  const at = (x, z) => ({ x: origin.x + x, z: origin.z + z });
  const addCollider = (x, z, w, d, topY) => colliders.push({
    minX: origin.x + x - w / 2, maxX: origin.x + x + w / 2,
    minZ: origin.z + z - d / 2, maxZ: origin.z + z + d / 2, topY
  });

  // A small ore outcrop: one interaction yields one unit of raw ore.
  const ore = new THREE.Group();
  ore.position.set(origin.x + 4, 0, origin.z + 4);
  group.add(ore);
  for (let i = 0; i < 7; i++) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28 + (i % 3) * 0.08, 0), i % 2 ? oreMaterial : oreVein);
    rock.position.set(Math.cos(i * 2.4) * 0.42, 0.22 + (i % 3) * 0.12, Math.sin(i * 2.4) * 0.35);
    rock.rotation.set(i * 0.3, i * 0.8, i * 0.2);
    rock.castShadow = true;
    ore.add(rock);
  }
  const oreBase = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.82, 0.18, 8), dark);
  oreBase.position.y = 0.08;
  ore.add(oreBase);
  addCollider(4, 4, 1.6, 1.5, 0.35);

  // The belt is built from the grid route, including turns around occupied machine cells.
  const beltGroup = new THREE.Group();
  beltGroup.position.set(origin.x, 0, origin.z);
  group.add(beltGroup);
  const rollers = [];
  const ingotBeltRollers = [];
  const ingotBeltGroup = new THREE.Group();
  ingotBeltGroup.position.set(origin.x, 0, origin.z);
  group.add(ingotBeltGroup);
  for (let i = 0; i < (ingotRoute?.path ?? []).length; i++) {
    const cell = ingotRoute.path[i];
    const previous = ingotRoute.path[Math.max(0, i - 1)];
    const next = ingotRoute.path[Math.min(ingotRoute.path.length - 1, i + 1)];
    const horizontal = previous.z === next.z;
    box(ingotBeltGroup, dark, cell.x, 0.18, cell.z, 0.96, 0.36, 0.96);
    box(ingotBeltGroup, steel, cell.x, 0.39, cell.z, 0.9, 0.08, 0.9);
    for (const side of [-1, 1]) {
      box(ingotBeltGroup, hazard,
        cell.x + (horizontal ? 0 : side * 0.43), 0.55,
        cell.z + (horizontal ? side * 0.43 : 0),
        horizontal ? 0.9 : 0.08, 0.22, horizontal ? 0.08 : 0.9);
    }
    for (const offset of [-0.25, 0.25]) {
      const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.82, 10), trim);
      roller.rotation.x = Math.PI / 2;
      roller.position.set(cell.x + (horizontal ? offset : 0), 0.43, cell.z + (horizontal ? 0 : offset));
      roller.castShadow = true;
      ingotBeltGroup.add(roller);
      ingotBeltRollers.push(roller);
    }
  }
  for (let i = 0; i < conveyorPath.length; i++) {
    const cell = conveyorPath[i];
    const previous = conveyorPath[Math.max(0, i - 1)];
    const next = conveyorPath[Math.min(conveyorPath.length - 1, i + 1)];
    const horizontal = previous.z === next.z;
    box(beltGroup, dark, cell.x, 0.18, cell.z, 0.96, 0.36, 0.96);
    box(beltGroup, steel, cell.x, 0.39, cell.z, 0.9, 0.08, 0.9);
    const sideOffset = 0.43;
    for (const side of [-1, 1]) {
      box(beltGroup, hazard,
        cell.x + (horizontal ? 0 : side * sideOffset), 0.55,
        cell.z + (horizontal ? side * sideOffset : 0),
        horizontal ? 0.9 : 0.08, 0.22, horizontal ? 0.08 : 0.9);
    }
    for (const offset of [-0.25, 0.25]) {
      const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.82, 10), trim);
      roller.rotation.x = Math.PI / 2;
      roller.position.set(cell.x + (horizontal ? offset : 0), 0.43, cell.z + (horizontal ? 0 : offset));
      roller.castShadow = true;
      beltGroup.add(roller);
      rollers.push(roller);
    }
    addCollider(cell.x, cell.z, 0.96, 0.96, 0.38);
  }
  const beltCargo = [];
  const beltCargoMaterial = material(0x9b805d, { metalness: 0.12, roughness: 0.88 });
  const beltCargoVein = material(0xd49a50, { metalness: 0.28, roughness: 0.5 });
  const miningInterval = 6;
  let miningElapsed = 0;
  const spawnOreCargo = () => {
    const cargo = new THREE.Group();
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.25, 0), beltCargo.length % 2 ? beltCargoMaterial : beltCargoVein);
    rock.position.y = 0.22;
    rock.rotation.set(0.3, 0.7, 0.2);
    rock.castShadow = true;
    cargo.add(rock);
    cargo.position.set(conveyorPath[0].x, 0.48, conveyorPath[0].z);
    beltGroup.add(cargo);
    const progress = beltCargo.length ? Math.min(...beltCargo.map(item => item.progress)) - 0.8 : 0;
    beltCargo.push({ group: cargo, progress });
  };

  // Show each automatic furnace-to-press transfer as a moving ingot.
  const machineTransfers = [];
  const transferMaterial = material(0xc78b4b, { metalness: 0.72, roughness: 0.3 });
  const transferGeometry = new THREE.BoxGeometry(0.42, 0.16, 0.28);
  const transferStart = ingotPath[0].clone();
  const transferEnd = ingotPath[ingotPath.length - 1].clone();
  const pointOnIngotRoute = progress => {
    const scaled = Math.max(0, Math.min(1, progress)) * (ingotPath.length - 1);
    const segment = Math.min(Math.floor(scaled), ingotPath.length - 2);
    return new THREE.Vector3().lerpVectors(ingotPath[segment], ingotPath[segment + 1], scaled - segment);
  };


  // Furnace: the glowing chamber is the actual production state indicator.
  const furnaceGroup = new THREE.Group();
  furnaceGroup.position.set(origin.x + 10, 0, origin.z + 4);
  group.add(furnaceGroup);
  box(furnaceGroup, dark, 0, 0.18, 0, 1.7, 0.36, 1.55);
  box(furnaceGroup, steel, 0, 1.0, 0, 1.45, 1.35, 1.25);
  box(furnaceGroup, dark, 0, 0.78, 0.64, 0.9, 0.72, 0.08);
  const furnaceFire = box(furnaceGroup, glow, 0, 0.8, 0.695, 0.58, 0.43, 0.035);
  const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.24, 0.95, 12), steel);
  chimney.position.set(0.35, 1.95, -0.2);
  chimney.castShadow = true;
  furnaceGroup.add(chimney);
  box(furnaceGroup, trim, 0, 1.72, 0, 1.58, 0.12, 1.38);
  for (const side of [-1, 1]) box(furnaceGroup, hazard, side * 0.72, 0.24, 0.79, 0.12, 0.18, 0.05);
  addCollider(10, 4, 1.9, 1.8, 0.36);

  // Press: the ram moves while the recipe is running.
  const pressGroup = new THREE.Group();
  pressGroup.position.set(origin.x + 16, 0, origin.z + 4);
  group.add(pressGroup);
  box(pressGroup, dark, 0, 0.18, 0, 1.9, 0.36, 1.65);
  for (const side of [-1, 1]) box(pressGroup, steel, side * 0.68, 1.25, 0, 0.2, 2.15, 1.15);
  box(pressGroup, trim, 0, 2.22, 0, 1.65, 0.22, 1.35);
  const ram = box(pressGroup, hazard, 0, 1.48, 0, 0.82, 0.75, 0.9);
  // The rod runs through the crosshead and carries the ram.
  box(ram, trim, 0, 0.8, 0, 0.2, 0.85, 0.2);
  box(pressGroup, steel, 0, 0.48, 0, 1.15, 0.12, 1.05);
  addCollider(16, 4, 2.1, 1.85, 0.36);

  // A readable status board makes the prototype legible without opening a separate UI.
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 400;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 2.25), new THREE.MeshBasicMaterial({ map: texture }));
  board.position.set(origin.x + 0.1, 2.15, origin.z + 2.2);
  group.add(board);
  const boardStand = new THREE.Group();
  boardStand.position.set(board.position.x, 0, board.position.z);
  group.add(boardStand);
  box(boardStand, dark, 0, 2.15, -0.035, 3.72, 2.37, 0.06);
  for (const side of [-1, 1]) {
    box(boardStand, steel, side * 1.5, 1.6, -0.115, 0.1, 3.2, 0.1);
    addCollider(0.1 + side * 1.5, 2.2 - 0.115, 0.1, 0.1, 3.2);
  }
  const summarizeBuffer = buffer => {
    const entries = Object.entries(buffer).filter(([, amount]) => amount > 0);
    return entries.length
      ? entries.map(([item, amount]) => `${itemLabel(item)} ×${amount}`).join(' / ')
      : t('sample.factory.emptyInputs');
  };
  const machineInputs = machine => summarizeBuffer(machine.inputs);
  const machineOutputs = machine => summarizeBuffer(machine.outputs);
  const getExtractorStatus = () => beltCargo.length >= 4
    ? t('sample.factory.extractorPaused')
    : t('sample.factory.extractorTimer', { seconds: Math.max(0, Math.ceil(miningInterval - miningElapsed)) });
  let lastExtractorStatus = getExtractorStatus();
  let lastBoardRender = -Infinity;
  const renderBoard = (force = false) => {
    // The board is a CanvasTexture; avoid rebuilding and uploading it every animation frame.
    const now = performance.now();
    if (!force && now - lastBoardRender < 250) return;
    lastBoardRender = now;
    ctx.fillStyle = '#17232a'; ctx.fillRect(0, 0, 640, 320);
    ctx.fillStyle = '#e8b44c'; ctx.fillRect(0, 0, 640, 12);
    ctx.fillStyle = '#f4f1e8'; ctx.font = 'bold 34px sans-serif';
    ctx.fillText(t('sample.factory.board'), 28, 58);
    ctx.font = '26px sans-serif'; ctx.fillStyle = '#c8d5da';
    ctx.fillText(t('sample.factory.oreCount', { count: inventory['raw-ore'] }), 30, 112);
    ctx.fillText(t('sample.factory.ingotCount', { count: inventory['metal-ingot'] }), 30, 158);
    ctx.fillText(t('sample.factory.plateCount', { count: inventory['metal-plate'] }), 30, 204);
    const furnaceState = furnace.remaining > 0 ? t('sample.factory.running', { seconds: furnace.remaining.toFixed(1) }) :
      furnace.output > 0 ? t('sample.factory.outputReady') : t('sample.factory.idle');
    const pressState = press.remaining > 0 ? t('sample.factory.running', { seconds: press.remaining.toFixed(1) }) :
      press.output > 0 ? t('sample.factory.outputReady') : t('sample.factory.idle');
    ctx.fillStyle = '#f4f1e8';
    ctx.fillText(t('sample.factory.furnaceState', { state: furnaceState }), 340, 112);
    ctx.fillText(t('sample.factory.pressState', { state: pressState }), 340, 158);
    ctx.fillText(t('sample.factory.extractorState', { state: getExtractorStatus() }), 30, 250);
    ctx.fillText(t('sample.factory.machineInputs', { items: machineInputs(furnace) }), 340, 204);
    ctx.fillText(t('sample.factory.machineInputs', { items: machineInputs(press) }), 340, 250);
    ctx.fillText(t('sample.factory.beltQueue', { count: beltCargo.length }), 30, 296);
    ctx.fillText(t('sample.factory.machineOutputs', { items: machineOutputs(furnace) }), 340, 296);
    ctx.fillText(t('sample.factory.machineOutputs', { items: machineOutputs(press) }), 340, 342);
    ctx.fillStyle = '#e8b44c'; ctx.font = '20px sans-serif';
    ctx.fillText('FAMBIA FACTORY  /  PROTOTYPE', 30, 374);
    texture.needsUpdate = true;
  };
  renderBoard(true);

  const notify = key => showToast(t('sample.factory.' + key));
  const itemLabel = item => {
    const key = 'sample.factory.item.' + item.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    const translated = t(key);
    return translated === key ? item.replace(/-/g, ' ') : translated;
  };
  const interact = (id, target, describe) => context.register('interactable', id, {
    action: () => active() ? ({ ...describe(), target, reach: 1.25 }) : null
  });

  interact('fambia-ore-outcrop', at(4, 5.15), () => ({
    name: t('sample.factory.ore'), verb: t('sample.factory.mine'),
    run: () => {
      mineOre(state);
      notify('mined');
      renderBoard(true);
    }
  }));
  interact('fambia-conveyor-loader', at(4, 9.05), () => ({
    name: t('sample.factory.conveyor'),
    verb: beltCargo.length >= 4 ? t('sample.factory.beltFull') :
      inventory['raw-ore'] > 0 ? t('sample.factory.loadBelt') : t('sample.factory.needOre'),
    run: () => {
      if (loadOreOntoConveyor(state, beltCargo.length)) {
        spawnOreCargo();
        notify('beltLoaded');
        invalidate();
      } else if (beltCargo.length >= 4) notify('beltFull');
      else notify('needOre');
      renderBoard(true);
    }
  }));
  interact('fambia-furnace', at(10, 5.15), () => {
    const status = getMachineRecipeStatus(state, 'furnace', 'smelt-ore');
    const missing = status?.missingInputs.map(input => `${itemLabel(input.item)} ×${input.amount}`).join('、');
    return {
    name: t('sample.factory.furnace'),
    verb: furnace.output ? t('sample.factory.collectIngot') :
      furnace.remaining > 0 ? t('sample.factory.working') :
      status?.canStart ? t('sample.factory.startSmelt') : missing || t('sample.factory.needOre'),
    run: () => {
      if (furnace.output > 0) {
        collectIngot(state);
        notify('collectedIngot');
      } else if (startSmelting(state)) {
        notify('smelting');
      } else if (furnace.remaining <= 0) notify('needOre');
      renderBoard(true);
      invalidate();
    }
  };
  });
  interact('fambia-press', at(16, 5.15), () => {
    const status = getMachineRecipeStatus(state, 'press', 'press-plate');
    const missing = status?.missingInputs.map(input => `${itemLabel(input.item)} ×${input.amount}`).join('、');
    const feedable = status?.missingInputs.find(input => (inventory[input.item] ?? 0) > 0);
    const transferable = (furnace.outputs['metal-ingot'] ?? 0) > 0 &&
      status?.missingInputs.some(input => input.item === 'metal-ingot');
    return {
    name: t('sample.factory.press'),
    verb: press.output ? t('sample.factory.collectPlate') :
      press.remaining > 0 ? t('sample.factory.working') :
      status?.canStart ? t('sample.factory.startPress') :
      transferable ? t('sample.factory.transferIngotToPress') :
      feedable ? t('sample.factory.feedPress', { item: itemLabel(feedable.item), count: Math.min(feedable.amount, inventory[feedable.item]) }) :
      missing || t('sample.factory.needIngot'),
    run: () => {
      if (press.output > 0) {
        collectPlate(state);
        notify('collectedPlate');
      } else if (transferable && transferMachineOutput(state, 'furnace', 'press', 'metal-ingot', 1)) {
        notify('transferredIngotToPress');
      } else if (feedable && loadMachineInputFromInventory(state, 'press', feedable.item, Math.min(feedable.amount, inventory[feedable.item]))) {
        notify('loadedPress');
      } else if (startPressing(state)) {
        notify('pressing');
      } else if (press.remaining <= 0) notify('needIngot');
      renderBoard(true);
      invalidate();
    }
  };
  });

  hooks.on('frame', dt => {
    if (!active()) return;
    // Keep simulation steps finite and bounded after tab suspension or invalid frame timing.
    const frameDelta = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.5)) : 0;
    let changed = false;
    // Refresh the board only when the displayed extractor countdown changes.
    const extractorStatus = getExtractorStatus();
    if (extractorStatus !== lastExtractorStatus) {
      lastExtractorStatus = extractorStatus;
      changed = true;
    }
    // The starter extractor feeds the belt automatically every six seconds.
    // Pause production at the belt capacity and resume as soon as space is available.
    if (beltCargo.length < 4) {
      miningElapsed = Math.min(miningInterval, miningElapsed + frameDelta);
      if (miningElapsed >= miningInterval && mineOre(state) && loadOreOntoConveyor(state, beltCargo.length)) {
        spawnOreCargo();
        miningElapsed = 0;
        changed = true;
      }
    } else {
      miningElapsed = Math.min(miningElapsed, miningInterval);
    }
    if (beltCargo.length) for (const roller of rollers) roller.rotation.z += frameDelta * 5;
    if (machineTransfers.length) for (const roller of ingotBeltRollers) roller.rotation.z += frameDelta * 5;
    for (let i = beltCargo.length - 1; i >= 0; i--) {
      const cargo = beltCargo[i];
      cargo.progress += frameDelta * 1.45;
      const segment = Math.max(0, Math.min(Math.floor(cargo.progress), conveyorPath.length - 2));
      // Negative progress extends the first belt segment back toward the loader.
      const fraction = cargo.progress < 0 ? cargo.progress : Math.min(1, cargo.progress - segment);
      const from = conveyorPath[segment];
      const to = conveyorPath[Math.min(segment + 1, conveyorPath.length - 1)];
      cargo.group.position.set(
        from.x + (to.x - from.x) * fraction,
        0.48,
        from.z + (to.z - from.z) * fraction
      );
      if (cargo.progress >= conveyorPath.length - 1) {
        // Keep the ore on the belt until the furnace confirms delivery.
        // A full or temporarily incompatible input must never destroy cargo.
        cargo.progress = conveyorPath.length - 1;
        if (deliverOreToFurnace(state)) {
          beltGroup.remove(cargo.group);
          beltCargo.splice(i, 1);
          notify('oreDelivered');
          changed = true;
        }
      }
    }
    for (let i = machineTransfers.length - 1; i >= 0; i--) {
      const transfer = machineTransfers[i];
      transfer.progress = Math.min(1, transfer.progress + frameDelta / 1.6);
      transfer.mesh.position.copy(pointOnIngotRoute(transfer.progress));
      transfer.mesh.position.y += Math.sin(transfer.progress * Math.PI) * 0.32;
      transfer.mesh.rotation.y += frameDelta * 2.5;
      if (transfer.progress >= 1) {
        group.remove(transfer.mesh);
        machineTransfers.splice(i, 1);
        changed = true;
      }
      changed = true;
    }

    const completed = tickFactoryMachines(state, frameDelta);
    if (completed.ingotReady) notify('ingotReady');
    if (completed.plateReady) notify('plateReady');

    // Start smelting as soon as the conveyor has delivered enough ore.
    // This keeps the starter line automatic instead of requiring a furnace click.
    const furnaceStatus = getMachineRecipeStatus(state, 'furnace', 'smelt-ore');
    if (furnaceStatus?.canStart && startSmelting(state)) {
      notify('smelting');
      changed = true;
    }

    // Feed the press automatically from the furnace output. The transfer
    // helper validates compatibility and keeps both buffers unchanged on failure.
    const pressStatus = getMachineRecipeStatus(state, 'press', 'press-plate');
    const missingIngot = pressStatus?.missingInputs.find(input => input.item === 'metal-ingot');
    if (missingIngot && (furnace.outputs['metal-ingot'] ?? 0) > 0) {
      const amount = Math.min(missingIngot.amount, furnace.outputs['metal-ingot']);
      if (transferMachineOutput(state, 'furnace', 'press', 'metal-ingot', amount)) {
        const ingot = new THREE.Mesh(transferGeometry, transferMaterial);
        ingot.castShadow = true;
        ingot.position.copy(transferStart);
        group.add(ingot);
        machineTransfers.push({ mesh: ingot, progress: 0 });
        changed = true;
      }
    }
    if (machineTransfers.length === 0 && getMachineRecipeStatus(state, 'press', 'press-plate')?.canStart && startPressing(state)) {
      notify('pressing');
      changed = true;
    }
    if (furnace.remaining > 0) {
      furnaceFire.material.emissiveIntensity = 1.1 + Math.sin(performance.now() / 120) * 0.35;
      changed = true;
    } else furnaceFire.material.emissiveIntensity = 0.25;
    if (press.remaining > 0) {
      ram.position.y = 1.1 + Math.sin((2 - press.remaining) * Math.PI * 2) * 0.16;
      changed = true;
    } else ram.position.y = 1.48;
    if (completed.ingotReady || completed.plateReady) changed = true;
    if (changed) renderBoard(true);
  }, { active: () => active() });

  return colliders;
}
