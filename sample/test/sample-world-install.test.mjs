import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createPluginHost } from '../../src/plugins.js';
import { createEntityService } from '../../src/world/entity/entity-service.js';
import { installGarden } from '../rooms/garden/install.js';
import { createFambiaFactoryRoom } from '../rooms/fambia-factory/index.js';

// sample-world の setup は context を渡す。庭・工場が旧 app 形（host/dialog 直下）を
// 読むと起動時に落ちるため、実 context で組み立てられることを固定する。
test('garden and factory install from a plugin context', () => {
  const context2d = () => new Proxy({}, {
    get: (_, key) => (key === 'createRadialGradient' || key === 'createLinearGradient'
      ? () => ({ addColorStop() {} })
      : key === 'getImageData' || key === 'createImageData'
        ? () => ({ data: new Uint8ClampedArray(512 * 512 * 4) })
        : key === 'measureText' ? () => ({ width: 10 }) : () => {}),
    set: () => true
  });
  const element = (tag = 'div') => ({
    tagName: tag.toUpperCase(), style: {}, dataset: {}, children: [],
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    append(...children) { this.children.push(...children); },
    appendChild(child) { this.children.push(child); return child; },
    remove() {}, addEventListener() {}, removeEventListener() {},
    setAttribute() {}, getAttribute: () => null,
    querySelector: () => null, querySelectorAll: () => [],
    getContext: context2d, toDataURL: () => 'data:image/png;base64,iVBORw0KGgo=', width: 0, height: 0, textContent: ''
  });
  const oldDocument = globalThis.document;
  const oldLocalStorage = globalThis.localStorage;
  globalThis.document = {
    createElement: element, body: element('body'),
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}
  };
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  try {
    const services = {
      t: (key) => key,
      ui: {
        dialog: { openDialog() {}, onDialogClose() {} },
        showToast() {},
        modal: { isOpen: () => false }
      },
      render: { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() },
      invalidate() {}
    };
    const host = createPluginHost(services);
    services.entities = createEntityService({ hooks: host.hooks, registries: host.registries, scene: services.render.scene, player: () => null });
    let garden;
    let factory;
    host.use({
      id: 'sample-world',
      setup(context) {
        garden = installGarden(context, new THREE.Group());
        factory = createFambiaFactoryRoom(new THREE.Group(), context);
        return {};
      }
    });
    assert.equal(typeof garden.installPlay, 'function');
    assert.ok(factory.colliders.length > 0);
    assert.ok(host.plugins.has('water'));
    assert.ok(services.entities.get('garden-paint'));
    assert.ok(host.registries.of('room').has('garden'));
  } finally {
    globalThis.document = oldDocument;
    globalThis.localStorage = oldLocalStorage;
  }
});
