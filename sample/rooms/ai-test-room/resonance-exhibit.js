import { staticCanvasTexture } from 'metaroom/canvas-texture.js';
import { createResonanceNodes } from './resonance-nodes.js';

export function installResonanceExhibit({ THREE, group, exhibit, hooks, isNearby, localPlayer, invalidate, x, z, text, host }) {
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
  }
