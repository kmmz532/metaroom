import * as THREE from 'three';
import { createHologram } from 'metaroom/plugins/hologram/index.js';
import { clampNumber } from './runtime.js';

export function createCodeLabUIHost({ group, hooks, camera, localPlayer, bx, bz, createHologram: createHologramFactory = createHologram }) {
    const uiPanels = new Map();
    const uiHost = {
      createPanel(id, options = {}, onEvent = () => {}) {
        if (uiPanels.size >= 8) throw new Error('Code Lab UI panel limit reached (8)');
        if (uiPanels.has(id)) throw new Error('Code Lab UI panel already exists: ' + id);
        const px = clampNumber(options.x ?? 2.4, -5, 5, 'ui panel x');
        const py = clampNumber(options.y ?? 2.0, 0.5, 4, 'ui panel y');
        const pz = clampNumber(options.z ?? -3.5, -8, 2, 'ui panel z');
        const width = clampNumber(options.width ?? 2.2, 1, 3.5, 'ui panel width');
        const height = clampNumber(options.height ?? 2.0, 0.8, 3, 'ui panel height');
        const title = String(options.title ?? 'Code Lab').slice(0, 50);
        const hologramPanel = createHologramFactory({
          group, hooks, camera, width, height, reach: 5,
          includeTransparentOccluders: true,
          occlusionRoots: [group.parent ?? localPlayer.group],
          position: new THREE.Vector3(bx + px, py, bz + pz),
          rotationY: 0, accent: '#5de3c1',
          canClick: () => (localPlayer.group.position.x - (bx + px)) ** 2 + (localPlayer.group.position.z - (bz + pz)) ** 2 < 25
        });
        const state = { hologram: hologramPanel, title, elements: [], onEvent };
        const refresh = () => hologramPanel.setContent({ padding: 0.07, gap: 0.025, elements: [
          { type: 'text', text: state.title, size: 'title', align: 'center', height: 0.11 },
          ...state.elements
        ] });
        state.refresh = refresh;
        uiPanels.set(id, state);
        try {
          refresh();
        } catch (error) {
          try {
            hologramPanel.dispose();
            uiPanels.delete(id);
          } catch (cleanupError) {
            // 破棄まで失敗した場合は管理情報を残し、runtime.dispose()で再試行する。
            throw new AggregateError([error, cleanupError], 'Code Lab UI panel creation and cleanup failed');
          }
          throw error;
        }
        return true;
      },
      addElement(id, element) {
        const state = uiPanels.get(id);
        if (!state) throw new Error('Code Lab UI panel not found: ' + id);
        if (state.elements.length >= 8) throw new Error('Code Lab UI element limit reached (8)');
        if (element?.type === 'text') {
          state.elements.push({ type: 'text', text: String(element.text ?? '').slice(0, 200), size: 'body', height: 0.10 });
        } else if (element?.type === 'button') {
          const callbackId = String(element.callbackId ?? '');
          if (!callbackId) throw new Error('UI button callback is required');
          state.elements.push({ type: 'button', label: String(element.label ?? 'Button').slice(0, 40), tone: 'success', height: 0.11, onClick: () => state.onEvent(callbackId) });
        } else throw new Error('Unsupported Code Lab UI element');
        try {
          state.refresh();
        } catch (error) {
          state.elements.pop();
          throw error;
        }
        return true;
      },
      clearPanel(id) {
        const state = uiPanels.get(id);
        if (!state) return false;
        const previousElements = state.elements;
        state.elements = [];
        try {
          state.refresh();
        } catch (error) {
          state.elements = previousElements;
          throw error;
        }
        return true;
      },
      removePanel(id) {
        const state = uiPanels.get(id);
        if (!state) return false;
        // 破棄が失敗した場合は管理情報を残し、後続のdisposeで再試行できるようにする。
        state.hologram.dispose();
        uiPanels.delete(id);
        return true;
      },
      hasPanels() { return uiPanels.size > 0; },
      dispose() {
        const errors = [];
        for (const id of [...uiPanels.keys()]) {
          try { this.removePanel(id); }
          catch (error) { errors.push(error); }
        }
        if (errors.length) throw new AggregateError(errors, 'Code Lab UI panel cleanup failed');
      }
    };
  return uiHost;
}
