import * as THREE from 'three';
import { createSurfaceView } from 'metaroom/ui/surface-view.js';
import { AI_TEST_MAP_PLACES, drawAiTestMap } from './map.js';
import { staticCanvasTexture } from 'metaroom/canvas-texture.js';
import { createLiveBatches } from 'metaroom/live-batch.js';
import { installShadowRelay } from './shadow-relay.js';
import { installGrandPiano } from './grand-piano.js';
import { buildLayout, roomPoint } from './layout.js';
import { GATE_SITES, sitePoint } from '../garden/gate-sites.js';
import { GARDEN } from '../garden/layout.js';
import { createResonanceNodes } from './resonance-nodes.js';
import { installCommonExhibits } from './common-exhibits.js';
import { installScienceExhibits } from './science-exhibits.js';
import { installWorkshopExhibits } from './workshop-exhibits.js';
import { installGlobeBrowser } from './globe-browser.js';
import { installWeatherDome } from './weather-dome.js';
import { installDreamAquarium } from './dream-aquarium.js';
import { installMeteorStrike } from './meteor-strike.js';
import { installReactionTable } from './reaction-table.js';
import { installFlockLantern } from './flock-lantern.js';
import { installMobControl } from './mob-control.js';
import { installPegDrop } from './peg-drop.js';
import { installModularSandbox } from './modular-sandbox.js';
import { installTidalOrrery } from './tidal-orrery.js';
import { installStudyQuiz } from './study-quiz.js';
import { installNewYearTree } from './new-year-tree.js';
import { installSpiQuiz } from './spi-quiz.js';
import { installCasino } from './casino.js';
import { installNetworkLab } from './network-lab.js';
import { installNetworkCampus } from './network-campus.js';
import { installGrokOracle } from './grok-oracle.js';
import { createGalleryCredits, installGallerySigns, mountPlaques } from './gallery-signs.js';
import { createSharedExhibits } from './shared-exhibits.js';
import { installAiRoomNpc } from './npc.js';

export const AI_TEST_ROOM = 'ai-test-room';
export const AI_TEST_ORIGIN = { x: 80, z: -40 };
const GATE = GATE_SITES['ai-test'], OUTSIDE = sitePoint(GATE, 0, 1.2);
export const AI_TEST_GATE = { x: GARDEN.x + GATE.x, z: GARDEN.z + GATE.z };
export const AI_TEST_BOUNDS = {
  minX: AI_TEST_ORIGIN.x - 56, maxX: AI_TEST_ORIGIN.x + 30,
  minZ: AI_TEST_ORIGIN.z - 96, maxZ: AI_TEST_ORIGIN.z + 6
};

export function installAiTestRoom(app, gardenGroup, auto = true, localPlayer = null, avatarModels = []) {
  const { host, scene, hooks, t, renderer, camera, invalidate, showToast } = app;
  const text = (key, values) => t('sample.aiTest.' + key, values);
  // An exhibit the visitor can operate. describe() returns the target, reach, name, verb and run.
  const exhibit = (id, describe) => host.registries.register('interactable', id, {
    action: () => (host.plugins.get('portal')?.room() === AI_TEST_ROOM ? describe() : null)
  });
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);
  const { x, z } = AI_TEST_ORIGIN;
  // Ambient exhibit animation is only needed while a visitor is nearby.
  // Keep the legacy behavior when no local player is available (e.g. isolated previews).
  const isNearby = (position, radius = 12) => {
    const playerPosition = localPlayer?.group?.position;
    if (!playerPosition) return true;
    const dx = playerPosition.x - position.x;
    const dz = playerPosition.z - position.z;
    return dx * dx + dz * dz <= radius * radius;
  };

  // Logic & Gravity Sandbox: a standalone instrument in the open centre of room G.
  // Keep it inside this room group so it follows the gallery's visibility lifecycle.
  const resonanceText = key => text('resonance.' + key);
  const resonance = createResonanceNodes(THREE, {
    translate: resonanceText,
    playAudioTone: options => host.plugins.get('audio')?.playTone(options),
    position: { x: x + 9.4, y: 0, z: z - 24 },
    radius: 2.1,
  });
  group.add(resonance.group);
  for (const { index, target } of resonance.getInteractionPoints()) {
    exhibit('ai-test-resonance-node-' + index, () => ({
      target,
      reach: 1.25,
      name: resonanceText('node') + ' ' + (index + 1),
      verb: resonanceText('resonate'),
      run: () => resonance.triggerNode(index),
    }));
  }
  // Use the same readable label treatment for all instrument controls.
  const addControlLabel = (button, title, fontSize = 48) => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#182b38';
    ctx.fillRect(0, 0, 256, 96);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold ' + fontSize + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, 128, 48, 240);
    const texture = staticCanvasTexture(canvas);
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(0.58, 0.22),
      new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide })
    );
    label.position.set(button.position.x, 1.12, button.position.z);
    // Face the visitor approaching from the pitch ring (positive Z).
    label.rotation.x = -Math.PI / 6;
    resonance.group.add(label);
  };
  // Separate controls outside the pitch ring avoid accidental notes while editing.
  const controls = [
    ['undo', resonanceText('undoName'), resonanceText('undo'), resonance.undoNote, 0x4fc3f7],
    ['replay', resonanceText('replayName'), resonanceText('replay'), resonance.replayPhrase, 0x81c784],
    ['clear', resonanceText('clearName'), resonanceText('clear'), resonance.clearPhrase, 0xffb74d],
  ];
  controls.forEach(([id, name, verb, run, color], i) => {
    const button = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.18, 0.36),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.25 })
    );
    button.position.set((i - 1) * 0.65, 0.85, -3.3);
    resonance.group.add(button);
    addControlLabel(button, verb);
    exhibit('ai-test-resonance-' + id, () => ({
      target: { x: resonance.group.position.x + button.position.x, z: resonance.group.position.z + button.position.z },
      reach: 1.1, name, verb, run,
    }));
  });
  // Manual composition lets visitors take their time between notes.
  const modeButton = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.18, 0.42),
    new THREE.MeshStandardMaterial({ color: 0x4fc3f7, emissive: 0x4fc3f7, emissiveIntensity: 0.35 })
  );
  modeButton.position.set(1.95, 0.85, -3.3);
  resonance.group.add(modeButton);
  exhibit('ai-test-resonance-mode', () => ({
    target: { x: resonance.group.position.x + modeButton.position.x, z: resonance.group.position.z + modeButton.position.z },
    reach: 0.8,
    name: resonance.isAutoEcho() ? resonanceText('automatic') : resonanceText('manual'),
    verb: resonance.isAutoEcho() ? resonanceText('switchManual') : resonanceText('switchAutomatic'),
    run: () => {
      const automatic = resonance.toggleAutoEcho();
      modeButton.material.color.setHex(automatic ? 0x4fc3f7 : 0x9575cd);
      modeButton.material.emissive.setHex(automatic ? 0x4fc3f7 : 0x9575cd);
      invalidate();
    },
  }));
  const tempoButton = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.18, 0.42),
    new THREE.MeshStandardMaterial({ color: 0xffd54f, emissive: 0xffd54f, emissiveIntensity: 0.35 })
  );
  tempoButton.position.set(-1.95, 0.85, -3.3);
  resonance.group.add(tempoButton);
  exhibit('ai-test-resonance-tempo', () => ({
    target: { x: resonance.group.position.x + tempoButton.position.x, z: resonance.group.position.z + tempoButton.position.z },
    reach: 0.8,
    name: resonanceText('speedName') + ': ' + resonance.getPlaybackRate() + '×',
    verb: resonanceText('changeSpeed'),
    run: () => {
      resonance.cyclePlaybackRate();
      updateTempoIndicator();
    },
  }));
  // Four illuminated ticks expose the selected speed before approaching the control.
  const tempoTicks = [0.5, 1, 1.5, 2].map((rate, i) => {
    const tick = new THREE.Mesh(
      new THREE.BoxGeometry(0.075, 0.025, 0.075),
      new THREE.MeshBasicMaterial({ color: 0x526a72 })
    );
    tick.position.set(tempoButton.position.x + (i - 1.5) * 0.095, 0.955, tempoButton.position.z);
    resonance.group.add(tick);
    return { rate, tick };
  });
  function updateTempoIndicator() {
    const rate = resonance.getPlaybackRate();
    for (const entry of tempoTicks) {
      entry.tick.material.color.setHex(entry.rate <= rate ? 0xffd54f : 0x526a72);
    }
    invalidate();
  }
  updateTempoIndicator();
  // Label the two outer controls just like the central editing buttons.
  for (const [button, title] of [[modeButton, resonanceText('mode')], [tempoButton, resonanceText('speed')]]) {
    addControlLabel(button, title);
  }
  // Memory controls occupy a second row, outside the pitch ring.
  const memoryButtons = [];
  const refreshMemoryIndicators = () => {
    for (const { slot, button, save } of memoryButtons) {
      const filled = resonance.hasMemory(slot);
      button.material.emissiveIntensity = filled ? 0.8 : 0.25;
      // Lower empty load buttons so availability is visible without relying on color.
      if (!save) button.position.y = filled ? 0.85 : 0.75;
    }
    invalidate();
  };
  for (let slot = 0; slot < 3; slot++) {
    for (const save of [true, false]) {
      const verb = save ? resonanceText('save') : resonanceText('load');
      const color = save ? 0x9575cd : 0x80cbc4;
      const button = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 0.18, 0.36),
        new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.25 })
      );
      button.position.set((slot - 1) * 1.35 + (save ? -0.31 : 0.31), 0.85, -2.65);
      resonance.group.add(button);
      addControlLabel(button, verb + ' ' + (slot + 1), 42);
      memoryButtons.push({ slot, button, save });
      exhibit('ai-test-resonance-memory-' + slot + '-' + (save ? 'save' : 'load'), () => {
        const filled = resonance.hasMemory(slot);
        if (!save && !filled) return null;
        return {
          target: { x: resonance.group.position.x + button.position.x, z: resonance.group.position.z + button.position.z },
          reach: 0.8,
          name: resonanceText('melody') + ' ' + (slot + 1) + (filled ? resonanceText('saved') : resonanceText('empty')),
          verb,
          run: () => {
            if (save) resonance.savePhrase(slot);
            else resonance.loadPhrase(slot);
            refreshMemoryIndicators();
          },
        };
      });
    }
  }
  refreshMemoryIndicators();
  hooks.on('frame', dt => {
    const position = localPlayer?.group?.position;
    // Ignore visitors on the mezzanine above the instrument.
    resonance.update(dt, position && Math.abs(position.y - resonance.group.position.y) < 2.5 ? [position] : []);
  }, { active: () => {
    const position = localPlayer?.group?.position;
    return group.visible && isNearby(resonance.group.position) &&
      (!position || Math.abs(position.y - resonance.group.position.y) < 2.5);
  } });
  const material = color => new THREE.MeshStandardMaterial({ color, roughness: 0.75 });
  const wall = material(0x263746), trim = material(0x8ab8c1);
  const box = (dx, y, dz, w, h, d, mat) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x + dx, y, z + dz);
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const { partitions, cameraCutaways } = buildLayout({ x, z, box, material });
  // Room L: a small recirculating rain-chain display, local to each visitor.
  // Transparent meshes stay outside live batching; no lights or colliders are needed.
  const rainDrops = [];
  const dropGeometry = new THREE.SphereGeometry(0.018, 8, 6);
  const dropMaterial = new THREE.MeshBasicMaterial({ color: 0xa9e5ef, transparent: true, opacity: 0.8 });
  const rippleGeometry = new THREE.RingGeometry(0.8, 1, 24);
  for (const side of [-1, 1]) {
    const point = roomPoint('L', side * 4.55, -5.55);
    const drop = new THREE.Mesh(dropGeometry, dropMaterial);
    drop.scale.y = 2.2;
    drop.position.set(x + point.x, 3.57, z + point.z);
    group.add(drop);
    const ripple = new THREE.Mesh(rippleGeometry, new THREE.MeshBasicMaterial({
      color: 0xc0edf0, transparent: true, opacity: 0, depthWrite: false
    }));
    ripple.rotation.x = -Math.PI / 2;
    ripple.position.set(drop.position.x, 2.766, drop.position.z);
    ripple.scale.setScalar(0.02);
    group.add(ripple);
    rainDrops.push({ drop, ripple, phase: side === 1 ? 0.65 : 0 });
  }
  hooks.on('frame', dt => {
    for (const entry of rainDrops) {
      entry.phase = (entry.phase + Math.min(0.1, Math.max(0, dt))) % 1.3;
      const fall = Math.min(1, entry.phase / 0.55);
      entry.drop.visible = entry.phase < 0.55;
      entry.drop.position.y = 3.57 - 0.79 * fall * fall;
      const rippleAge = Math.max(0, (entry.phase - 0.55) / 0.75);
      entry.ripple.scale.setScalar(0.02 + 0.09 * rippleAge);
      entry.ripple.material.opacity = entry.phase >= 0.55 ? 0.75 * (1 - rippleAge) : 0;
    }
  }, { active: () => group.visible && rainDrops.some(({ drop }) => isNearby(drop.position, 10)) });
  // Painted canvas textures, for exhibits that want gradients and patterns
  // instead of the room's usual flat colours.
  const canvasTexture = (width, height, paint) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    paint(canvas.getContext('2d', { willReadFrequently: true }), width, height);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
  };

  const wood = material(0x79583e), frame = material(0x182b38);
  const colliders = [];
  const seats = [];
  const plaques = [];
  const { credit, nameplate } = createGalleryCredits({ x, z, group, wood, plaques });
  const shared = createSharedExhibits({ entities: app.entities });
  const context = { x, z, group, box, material, canvasTexture, exhibit, hooks, text, wall, trim, wood, frame, colliders, partitions, seats, host, localPlayer, isNearby, credit, nameplate, plaques, shared, entities: app.entities };
  const { sculpture, display } = installCommonExhibits(context);
  installScienceExhibits({ ...context, sculpture, display });
  installWorkshopExhibits(context);
  installGlobeBrowser({ ...context, display });
  installWeatherDome(context);
  installDreamAquarium(context);
  installMeteorStrike(context);
  installReactionTable(context);
  installFlockLantern(context);
  installPegDrop(context);
  installModularSandbox(context);
  installTidalOrrery(context);
  installStudyQuiz(context);
  installNewYearTree(context);
  installSpiQuiz(context);
  installNetworkCampus(context);
  installGrokOracle(context);

  // The west-wing directory doubles as the AI room's interactive guide map.
  // Both faces are selectable so visitors can approach it from either side.
  const mapFront = group.getObjectByName('ai-test-room-map-front');
  const mapBack = group.getObjectByName('ai-test-room-map-back');
  const mapPortal = host.plugins.get('portal');
  const modal = app.modal;
  if (camera && modal && mapFront && mapBack && mapPortal) {
    const mapView = createSurfaceView({
      camera, modal, hooks, id: 'ai-test-room-map',
      label: 'AIテストルームマップ', closeLabel: text('map.close')
    });
    const frontTarget = { x: x - 13, z: z - 28.15 };
    const backTarget = { x: x - 13, z: z - 30.45 };

    function openMap(board, anchor) {
      const { width, height } = board.geometry.parameters;
      const element = document.createElement('div');
      element.className = 'garden-map';
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(width * 240);
      canvas.height = Math.round(height * 240);
      const position = localPlayer?.group?.position;
      const here = position ? { x: position.x - x, z: position.z - z } : { x: -13, z: -29.18 };
      const targets = drawAiTestMap(canvas.getContext('2d'), canvas.width, canvas.height, here, { labels: false });
      element.append(canvas);

      for (const target of targets) {
        const place = AI_TEST_MAP_PLACES.find(item => item.id === target.id);
        if (!place) continue;
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = place.label;
        button.style.left = `${((target.x + target.width / 2) / canvas.width) * 100}%`;
        button.style.top = `${((target.y + target.height / 2) / canvas.height) * 100}%`;
        button.onclick = () => {
          if (mapPortal.room() !== AI_TEST_ROOM) return;
          const portalId = 'ai-test-room-map:' + place.id;
          const remove = mapPortal.add({
            id: portalId, rooms: [AI_TEST_ROOM, AI_TEST_ROOM],
            anchor, reach: 3, teleport: true,
            destination: () => ({
              x: x + place.destination.x,
              z: z + place.destination.z
            }),
            facing: () => place.yaw
          });
          mapView.close({ instant: true });
          try {
            if (!mapPortal.use(portalId)) showToast?.('移動できません。案内板の近くで操作してください。');
          } finally { remove(); }
        };
        element.append(button);
      }
      mapView.open({ object: board, center: [0, 0, 0], size: [width, height] }, element);
    }

    host.registries.register('interactable', 'ai-test-room-map', {
      action: () => mapPortal.room() === AI_TEST_ROOM ? [
        {
          target: frontTarget, name: 'AIテストルームマップ',
          verb: 'マップを開く', reach: 2.4, dialog: true,
          run: () => openMap(mapFront, frontTarget)
        },
        {
          target: backTarget, name: 'AIテストルームマップ',
          verb: 'マップを開く', reach: 2.4, dialog: true,
          run: () => openMap(mapBack, backTarget)
        }
      ] : null
    });
  }
  installMobControl(context);
  const casinoShift = -35;
  const casinoContext = {
    ...context,
    z: z + casinoShift,
    box: (dx, y, dz, w, h, d, mat) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(x + dx, y, z + casinoShift + dz);
      mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    }
  };
  installNetworkLab(context);
  installCasino(casinoContext);
  installShadowRelay(context);
  installGrandPiano({ ...context, roomId: AI_TEST_ROOM });
  installGallerySigns(context);
  mountPlaques(plaques, group, wood);
  installAiRoomNpc({
    ...context, roomId: AI_TEST_ROOM, renderer, camera, invalidate, showToast,
    t, dialog: app.dialog, view: localPlayer?.view, avatarModels
  });
  // Threshold echoes: walking through the learning wing leaves a fading light
  // in the architectural lintels. Local artwork, not shared gameplay state.
  const echoLamps = [];
  for (const dx of [24]) {
    for (const dz of [-6, -18, -30]) {
      // Mount the luminous ribbon below the solid lintel, not inside it.
      const lamp = box(dx, 2.68, dz, 3.8, 0.035, 0.24,
        new THREE.MeshBasicMaterial({ color: 0x526a72 }));
      echoLamps.push({ lamp, energy: 0 });
    }
  }
  // A second ribbon in the floor sill makes the artwork visible in first-person
  // view without adding a collision surface or an actual light source.
  for (const echo of echoLamps) {
    const p = echo.lamp.position;
    echo.floor = box(p.x - x, 0.027, p.z - z, 3.8, 0.006, 0.09,
      new THREE.MeshBasicMaterial({ color: 0x526a72 }));
  }
  // A row of light beads carries the threshold echo outward from its centre.
  // The beads sit under the lintel and remain purely decorative.
  for (const echo of echoLamps) {
    const p = echo.lamp.position;
    echo.beads = [];
    for (let i = -3; i <= 3; i++) {
      const bead = box(p.x - x + i * 0.48, 2.645, p.z - z, 0.19, 0.025, 0.16,
        new THREE.MeshBasicMaterial({ color: 0x526a72 }));
      echo.beads.push({ bead, distance: Math.abs(i) });
    }
  }
  const restingColor = new THREE.Color(0x526a72);
  const echoColor = new THREE.Color(0xffd28a);
  const afterglowColor = new THREE.Color(0x65cce8);
  // Crossing direction changes the hue of the lingering trace.
  let previousEchoZ = null;
  const northEchoColor = new THREE.Color(0x9abaff);
  hooks.on('frame', dt => {
    const position = localPlayer?.group?.position;
    const deltaZ = position && previousEchoZ !== null ? position.z - previousEchoZ : 0;
    previousEchoZ = position?.z ?? null;
    for (const echo of echoLamps) {
      const p = echo.lamp.position;
      const nearby = position && Math.abs(position.y) < 1.8 &&
        Math.abs(position.x - p.x) < 2.3 && Math.abs(position.z - p.z) < 0.8;
      // Capture crossing speed in world units per second; ignore discontinuities.
      const speed = dt > 0 && dt < 0.25 ? Math.abs(deltaZ) / dt : 0;
      if (nearby && speed > 0.15 && speed < 15) {
        echo.northbound = deltaZ < 0;
        echo.pace = Math.min(1, speed / 5);
      }
      const pace = echo.pace ?? 0.4;
      const hue = echo.northbound ? northEchoColor : echoColor;
      // Send a short preview towards the next threshold in the walking direction.
      const source = echoLamps.find(other => other !== echo &&
        Math.abs(other.lamp.position.z - p.z) === 12 &&
        (other.northbound ? p.z < other.lamp.position.z : p.z > other.lamp.position.z) &&
        position && Math.abs(position.y) < 1.8 &&
        Math.abs(position.x - other.lamp.position.x) < 2.3 &&
        Math.abs(position.z - other.lamp.position.z) < 0.8);
      const target = nearby ? 1 : source ? 0.28 : 0;
      const rate = nearby ? 5 + pace * 10 : 0.45 + pace * 1.1;
      echo.energy += (target - echo.energy) * (1 - Math.exp(-rate * Math.max(0, dt)));
      echo.lamp.material.color.copy(restingColor).lerp(hue, echo.energy);
      echo.floor.material.color.copy(echo.lamp.material.color);
      // A cool afterglow distinguishes a recently crossed threshold from an active one.
      if (!nearby) echo.floor.material.color.lerp(afterglowColor, echo.energy * 0.85);
      for (const { bead, distance } of echo.beads) {
        const strength = Math.max(0, Math.min(1, echo.energy * 1.6 - distance * 0.2));
        bead.material.color.copy(restingColor).lerp(hue, strength);
      }
    }
  }, { active: () => group.visible });

  // 展示が多く、同じ材質の小さな部品が数千個になるため、動いていない物をまとめて描く
  let batches = null;
  function* build() {
    const made = createLiveBatches({ root: group, exclude: cameraCutaways.flatMap(({ object, lower }) => [object, lower]), deferred: true });
    yield* made.steps();
    batches = made;
  }
  hooks.filter('render:frame', (draw, view) => () => {
    if (group.visible) batches?.update(view);
    return draw();
  });

  host.registries.register('room', AI_TEST_ROOM, {
    // AIルームは身体同士が柔らかく押し合う
    avatarCollision: 'soft',
    group, build, bounds: AI_TEST_BOUNDS,
    cameraCutaway: { parts: cameraCutaways },
    colliders: () => colliders, supports: () => colliders,
    ceilingAt: pos => {
      const underMezzanine = pos.z < z - 19.15 && pos.z > z - 26.45;
      return pos.y >= 3.72 || !underMezzanine ? 6.15 : 3.72;
    }
  });
  const gateApi = host.plugins.get('portal-gate');
  const portal = host.plugins.get('portal');
  const note = t('sample.portal.to');
  const entrance = gateApi.create({ color: 0x22d3ee, view: 'ai-test-room/portal-view', sign: { name: t('sample.portal.aiTest'), note } });
  entrance.position.set(AI_TEST_GATE.x, 0, AI_TEST_GATE.z);
  entrance.rotation.y = GATE.yaw;
  gardenGroup.add(entrance);
  const exit = gateApi.create({ color: 0x38bdf8, view: 'garden/portal-view', sign: { name: t('sample.portal.garden'), note } });
  exit.position.set(x, 0, z + 5);
  exit.rotation.y = Math.PI;
  group.add(exit);
  portal.add({ id: 'to-ai-test-room', rooms: ['garden', AI_TEST_ROOM], anchor: entrance,
    reach: 0.5, auto, teleport: true, name: t('sample.portal.aiTest'),
    destination: () => ({ x, z: z + 3.8 }), facing: () => Math.PI });
  portal.add({ id: 'ai-test-room-to-garden', rooms: [AI_TEST_ROOM, 'garden'], anchor: exit,
    reach: 0.5, auto, teleport: true, name: t('sample.portal.garden'),
    destination: () => ({ x: GARDEN.x + OUTSIDE.x, z: GARDEN.z + OUTSIDE.z }), facing: () => GATE.yaw });
  return seats;
}
