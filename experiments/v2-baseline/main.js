import 'metaroom/ui/style.css';
import * as THREE from 'three';
import { createMetaroom, createPlayer } from 'metaroom';
import { restoreCanvasDrawing, staticCanvasTexture } from 'metaroom/canvas-texture.js';
import portal from 'metaroom/plugins/portal';
import { BaselineSnapshots } from './snapshot-controls.js';
import { createBaselineWorld, registerBaselineRooms, baselineDevice, portalDefinitions, PORTALS, SPAWNS, PROBES } from './world.js';
import { createBaselineNavigation } from './navigation.js';
import multiplayer, { lang as multiplayerLang } from 'metaroom/plugins/multiplayer';
import { BASELINE_WORLD_ID } from './device-state.js';

async function start() {
  const app = createMetaroom({ title: 'MetaRoom v2 baseline', background: 0x94a3b8, lang: [multiplayerLang],
    help: 'WASD / touch joystick: move. E / right click: interact. X: sit. V: change view.' });
  const { scene, host, frame } = app;
  const snapshots = new BaselineSnapshots(app);
  // A shared session starts fresh; the Host state reaches the participants.
  const shared = new URLSearchParams(location.search).get('share') === 'p2p';
  const world = createBaselineWorld(scene);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x475569, 2));
  registerBaselineRooms(host, world);
  host.registries.register('keybind', 'interact', { key: 'KeyE', label: 'Interact', group: 'Controls' });
  frame.addButton({ area: 'action', id: 'btn-action', className: 'hidden' });
  frame.addButton({ area: 'action', id: 'btn-sit-sub', className: 'hidden' });
  frame.addButton({ area: 'view', id: 'btn-view', label: 'View' });
  frame.addButton({ area: 'toolbarEnd', label: 'Settings', onClick: () => app.settings.open() });
  frame.addButton({ area: 'toolbarEnd', label: 'Help', onClick: () => frame.toggleHelp() });
  const player = createPlayer(app, {
    spawn: [SPAWNS.lab.x, 0, SPAWNS.lab.z],
    // Existing box avatar keeps the fixture independent of model downloads.
    avatar: { defaultModels: [] }, prefPrefix: 'v2-baseline:', ceiling: 6,
    seats: () => world.rooms[host.plugins.get('portal')?.room() ?? 'lab'].seats
  });
  player.view.setYaw(SPAWNS.lab.yaw);
  // Portal, place menu and respawn share one Destination registry (V2-04).
  const navigation = createBaselineNavigation({
    worldId: BASELINE_WORLD_ID, spawns: SPAWNS, currentRoom: 'lab',
    apply: ({ destination, arrival }) => {
      player.interaction.cancelApproach();
      portals.setRoom(destination.roomId);
      player.group.position.set(...arrival.position);
      player.group.rotation.y = arrival.yaw;
      player.view.setYaw(arrival.yaw);
    }
  });
  host.use(portal({ room: 'lab', player: { group: player.group }, portals: portalDefinitions(navigation), destinations: navigation.registry,
    view: { setYaw: yaw => player.view.setYaw(yaw) },
    posture: { isSitting: () => player.sitState.active, isJumping: () => player.movement.jump.active,
      isProne: () => player.movement.isProne() }
  }));
  const portals = host.plugins.get('portal');
  if (shared) {
    host.use(multiplayer({
      idPrefix: 'metaroom-v2-baseline-',
      bounds: { x: 64, yMin: -8, yMax: 16, z: 64 },
      nameStorageKey: 'metaroom-v2-baseline:player-name',
      sharePreferenceKey: 'metaroom-v2-baseline:avatar-sharing:v1',
      toolbar: document.querySelector('.toolbar')
    }));
    frame.addButton({ label: 'マルチ', onClick: () => host.plugins.get('multiplayer')?.openPanel() });
  }

  // Labels cover the two reported resource types: immutable pixel source and
  // dynamic Canvas with redraw callback. Neither requires external assets.
  function label(parent, text, width, height, x, y, z, { dynamic = false, name = '', yaw = 0 } = {}) {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 128;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let value = text;
    const paint = () => {
      ctx.fillStyle = '#183044';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 44px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(value, 256, 64);
    };
    paint();
    const texture = dynamic ? restoreCanvasDrawing(new THREE.CanvasTexture(canvas), paint) : staticCanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide }));
    mesh.name = name;
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw;
    parent.add(mesh);
    return next => { value = next; paint(); texture.needsUpdate = true; };
  }
  const updateBoard = label(world.rooms.lab.group, 'CLOSED · 0', 3.9, .98, -2.4, 1.1, 5.14,
    { dynamic: true, name: 'baseline-door-state-label', yaw: Math.PI });
  for (const { from, to, position } of PORTALS) {
    const mesh = new THREE.Mesh(new THREE.TorusGeometry(.72, .06, 8, 32), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    mesh.position.set(position.x, 1, position.z);
    world.rooms[from].group.add(mesh);
    label(world.rooms[from].group, 'TO ' + to.toUpperCase(), 1.8, .45, position.x, 2.1, position.z);
  }
  host.use(baselineDevice(world, portals.room,
    (open, count) => updateBoard((open ? 'OPEN' : 'CLOSED') + ' · ' + count)));
  if (!shared) {
    await snapshots.load();
    snapshots.addControls();
  }

  function visit(id) {
    if (portals.isUsing() || navigation.inProgress() || player.sitState.active ||
        player.movement.jump.active || player.movement.isProne() ||
        player.group.position.y !== 0) return false;
    navigation.visit(id).then(({ ok }) => { if (!ok) app.showToast('Travel failed. You stayed in place.'); });
    return true;
  }
  for (const id of Object.keys(SPAWNS))
    frame.addButton({ label: id, onClick: () => { if (!visit(id)) app.showToast('Return to the ground first.'); } });
  app.setDebugActive(new URLSearchParams(location.search).has('debug'));
  app.start(dt => player.update(dt));
  // Local experiment only; the normal Sample does not load this page.
  if (new URLSearchParams(location.search).has('debug')) {
    globalThis.baseline = {
      app, player, portals, world, visit, navigation, door: host.plugins.get('baseline-device').door, probes: PROBES,
      performance: () => app.performance?.data(),
      resetPerformance: () => app.performance?.reset(),
      rendererInfo: () => ({ memory: { ...app.renderer.info.memory }, render: { ...app.renderer.info.render } })
    };
  }
}

start().catch(error => { console.error('Baseline initialization failed', error); });
