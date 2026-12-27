import * as THREE from 'three';
import { createHologram } from 'metaroom/plugins/hologram';
import { finiteNumber } from './runtime.js';

export function createCodeLabUIHost({ group, hooks, camera, localPlayer, bx, bz, createHologram: createHologramFactory = createHologram }) {
    const uiPanels = new Map();
    const uiHost = {
      createPanel(id, options = {}, onEvent = () => {}) {
        if (uiPanels.has(id)) throw new Error('Code Lab UI panel already exists: ' + id);
        const px = finiteNumber(options.x ?? 2.4, 'ui panel x');
        const py = finiteNumber(options.y ?? 2.0, 'ui panel y');
        const pz = finiteNumber(options.z ?? -3.5, 'ui panel z');
        const width = finiteNumber(options.width ?? 2.2, 'ui panel width');
        const height = finiteNumber(options.height ?? 2.0, 'ui panel height');
        const title = String(options.title ?? 'Code Lab');
        const hologramPanel = createHologramFactory({
          group, hooks, camera, width, height, reach: options.reach ?? 5,
          includeTransparentOccluders: true,
          occlusionRoots: [group.parent ?? localPlayer.group],
          position: new THREE.Vector3(bx + px, py, bz + pz),
          rotationY: options.rotationY ?? 0, accent: options.accent ?? '#5de3c1',
          canClick: options.canClick || (() => (localPlayer.group.position.x - (bx + px)) ** 2 + (localPlayer.group.position.z - (bz + pz)) ** 2 < 25)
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
        if (element?.type === 'text') {
          state.elements.push({ size: 'body', height: 0.10, ...element, text: String(element.text ?? '') });
        } else if (element?.type === 'button') {
          const callbackId = String(element.callbackId ?? '');
          const onClick = typeof element.onClick === 'function' ? element.onClick : () => state.onEvent(callbackId);
          state.elements.push({ tone: 'success', height: 0.11, ...element, label: String(element.label ?? 'Button'), onClick });
        } else if (element && typeof element === 'object' && element.type) {
          // html などホログラム要素をそのまま渡せる。
          state.elements.push(element);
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
      getPanel(id) { return uiPanels.get(id); },
      listPanels() { return [...uiPanels.values()]; },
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
