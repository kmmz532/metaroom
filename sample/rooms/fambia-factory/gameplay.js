import * as THREE from 'three';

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

export function installFambiaFactoryGameplay({ group, host, hooks, showToast, t, origin }) {
  const portal = () => host.plugins.get('portal');
  const active = () => portal()?.area() === 'fambia-factory';
  const material = (color, options = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.72, ...options });
  const steel = material(0x56636a, { metalness: 0.55, roughness: 0.38 });
  const dark = material(0x20282c, { metalness: 0.35 });
  const trim = material(0xb6c1c5, { metalness: 0.65, roughness: 0.3 });
  const hazard = material(0xe7ae28);
  const oreMaterial = material(0x8c7760, { roughness: 0.95 });
  const oreVein = material(0xc78b4b, { metalness: 0.35, roughness: 0.45 });
  const glow = material(0xff9b38, { emissive: 0xff5b12, emissiveIntensity: 1.5 });
  const colliders = [];
  const inventory = { 'raw-ore': 0, 'metal-ingot': 0, 'metal-plate': 0 };
  const furnace = { remaining: 0, output: 0, buffer: 0 };
  const press = { remaining: 0, output: 0 };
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

  // A short conveyor transports mined ore into the furnace's input buffer.
  const beltGroup = new THREE.Group();
  beltGroup.position.set(origin.x + 7, 0, origin.z + 8);
  group.add(beltGroup);
  box(beltGroup, dark, 0, 0.18, 0, 6.6, 0.36, 1.35);
  box(beltGroup, steel, 0, 0.39, 0, 6.35, 0.08, 1.12);
  for (const side of [-1, 1]) {
    box(beltGroup, hazard, 0, 0.55, side * 0.61, 6.5, 0.22, 0.08);
  }
  const rollers = [];
  for (let x = -2.85; x <= 2.86; x += 0.55) {
    const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 1.12, 12), trim);
    roller.rotation.x = Math.PI / 2;
    roller.position.set(x, 0.43, 0);
    roller.castShadow = true;
    beltGroup.add(roller);
    rollers.push(roller);
  }
  const beltCargo = [];
  const beltCargoMaterial = material(0x9b805d, { metalness: 0.12, roughness: 0.88 });
  const beltCargoVein = material(0xd49a50, { metalness: 0.28, roughness: 0.5 });
  addCollider(7, 8, 6.8, 1.55, 0.38);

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
  box(pressGroup, steel, 0, 0.48, 0, 1.15, 0.12, 1.05);
  addCollider(16, 4, 2.1, 1.85, 0.36);

  // A readable status board makes the prototype legible without opening a separate UI.
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 320;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 1.8), new THREE.MeshBasicMaterial({ map: texture }));
  board.position.set(origin.x + 0.1, 2.15, origin.z + 2.2);
  group.add(board);
  const renderBoard = () => {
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
    ctx.fillText(t('sample.factory.pressState', { state: pressState }), 340, 158);\n    ctx.fillText(t('sample.factory.furnaceBuffer', { count: furnace.buffer }), 340, 204);\n    ctx.fillText(t('sample.factory.beltQueue', { count: beltCargo.length }), 30, 250);
    ctx.fillStyle = '#e8b44c'; ctx.font = '20px sans-serif';
    ctx.fillText('FAMBIA FACTORY  /  PROTOTYPE', 30, 282);
    texture.needsUpdate = true;
  };
  renderBoard();

  const notify = key => showToast(t('sample.factory.' + key));
  const interact = (id, target, describe) => host.registries.register('interactable', id, {
    action: () => active() ? ({ ...describe(), target, reach: 1.25 }) : null
  });

  interact('fambia-ore-outcrop', at(4, 5.15), () => ({
    name: t('sample.factory.ore'), verb: t('sample.factory.mine'),
    run: () => {
      inventory['raw-ore']++;
      notify('mined');
      renderBoard();
    }
  }));
  interact('fambia-conveyor-loader', at(4, 9.05), () => ({
    name: t('sample.factory.conveyor'),
    verb: beltCargo.length >= 4 ? t('sample.factory.beltFull') :
      inventory['raw-ore'] > 0 ? t('sample.factory.loadBelt') : t('sample.factory.needOre'),
    run: () => {
      if (inventory['raw-ore'] > 0 && beltCargo.length < 4) {
        inventory['raw-ore']--;
        const cargo = new THREE.Group();
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.25, 0), beltCargo.length % 2 ? beltCargoMaterial : beltCargoVein);
        rock.position.y = 0.22;
        rock.rotation.set(0.3, 0.7, 0.2);
        rock.castShadow = true;
        cargo.add(rock);
        cargo.position.set(-2.65, 0.48, 0);
        beltGroup.add(cargo);
        beltCargo.push({ group: cargo, progress: 0 });
        notify('beltLoaded');
      } else if (beltCargo.length >= 4) notify('beltFull');
      else notify('needOre');
      renderBoard();
    }
  }));
  interact('fambia-furnace', at(10, 5.15), () => ({
    name: t('sample.factory.furnace'),
    verb: furnace.output ? t('sample.factory.collectIngot') :
      furnace.remaining > 0 ? t('sample.factory.working') :
      furnace.buffer >= 2 ? t('sample.factory.startSmelt') : t('sample.factory.needOre'),
    run: () => {
      if (furnace.output > 0) {
        inventory['metal-ingot'] += furnace.output;
        furnace.output = 0;
        notify('collectedIngot');
      } else if (furnace.remaining <= 0 && furnace.buffer >= 2) {
        furnace.buffer -= 2;
        furnace.remaining = 3;
        notify('smelting');
      } else if (furnace.remaining <= 0) notify('needOre');
      renderBoard();
    }
  }));
  interact('fambia-press', at(16, 5.15), () => ({
    name: t('sample.factory.press'),
    verb: press.output ? t('sample.factory.collectPlate') :
      press.remaining > 0 ? t('sample.factory.working') :
      inventory['metal-ingot'] >= 1 ? t('sample.factory.startPress') : t('sample.factory.needIngot'),
    run: () => {
      if (press.output > 0) {
        inventory['metal-plate'] += press.output;
        press.output = 0;
        notify('collectedPlate');
      } else if (press.remaining <= 0 && inventory['metal-ingot'] >= 1) {
        inventory['metal-ingot']--;
        press.remaining = 2;
        notify('pressing');
      } else if (press.remaining <= 0) notify('needIngot');
      renderBoard();
    }
  }));

  hooks.on('frame', dt => {
    if (!active()) return;
    let changed = false;
    for (const roller of rollers) roller.rotation.z += dt * 5;
    for (let i = beltCargo.length - 1; i >= 0; i--) {
      const cargo = beltCargo[i];
      cargo.progress += dt * 1.45;
      cargo.group.position.x = -2.65 + cargo.progress;
      if (cargo.progress >= 5.3) {
        beltGroup.remove(cargo.group);
        beltCargo.splice(i, 1);
        furnace.buffer++;
        notify('oreDelivered');
        changed = true;
      }
    }
    if (furnace.remaining > 0) {
      furnace.remaining = Math.max(0, furnace.remaining - dt);
      furnaceFire.material.emissiveIntensity = 1.1 + Math.sin(performance.now() / 120) * 0.35;
      if (furnace.remaining === 0) { furnace.output++; notify('ingotReady'); }
      changed = true;
    } else furnaceFire.material.emissiveIntensity = 0.25;
    if (press.remaining > 0) {
      press.remaining = Math.max(0, press.remaining - dt);
      ram.position.y = 1.1 + Math.sin((2 - press.remaining) * Math.PI * 2) * 0.16;
      if (press.remaining === 0) { press.output++; ram.position.y = 1.48; notify('plateReady'); }
      changed = true;
    } else ram.position.y = 1.48;
    if (changed) renderBoard();
  });

  return colliders;
}
