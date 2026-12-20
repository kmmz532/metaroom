import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createFacePreview } from '../src/player/face-preview.js';

function rendererMock() {
  const clearColor = new THREE.Color(0x345678);
  const viewport = new THREE.Vector4(2, 3, 790, 590);
  const scissor = new THREE.Vector4(4, 5, 700, 500);
  let clearAlpha = 0.75;
  let scissorTest = false;
  let depthClearCount = 0;
  let target = { name: 'previous-target' };
  return {
    domElement: {
      getBoundingClientRect: () => ({ left: 100, top: 50, right: 900, bottom: 650, width: 800, height: 600 })
    },
    autoClear: true,
    getSize: value => value.set(800, 600),
    getViewport: value => value.copy(viewport),
    getScissor: value => value.copy(scissor),
    getScissorTest: () => scissorTest,
    getRenderTarget: () => target,
    getClearColor: value => value.copy(clearColor),
    getClearAlpha: () => clearAlpha,
    setClearColor: (color, alpha) => { clearColor.copy(color); clearAlpha = alpha; },
    clearDepth: () => { depthClearCount++; },
    getDepthClearCount: () => depthClearCount,
    setRenderTarget: value => { target = value; },
    setScissorTest: value => { scissorTest = value; },
    setViewport: (...values) => viewport.set(...(values.length === 1 ? values[0].toArray() : values)),
    setScissor: (...values) => scissor.set(...(values.length === 1 ? values[0].toArray() : values)),
    currentViewport: () => viewport.toArray(),
    currentScissor: () => scissor.toArray(),
    currentClearColor: () => clearColor.clone()
  };
}

test('face mirror is off by default and can be toggled', () => {
  const renderer = rendererMock();
  const preview = createFacePreview({
    renderer, scene: new THREE.Scene(), actor: new THREE.Group(),
    avatar: { root: new THREE.Group() }, rig: () => null, height: () => 1.7, render() {}
  });
  assert.equal(preview.state.enabled, false);
  assert.equal(preview.toggle(), true);
  assert.equal(preview.state.enabled, true);
  assert.equal(preview.toggle(), false);
  preview.dispose();
  assert.equal(preview.state.enabled, false);
});

test('face mirror overlays the avatar on the existing world and restores the main scene', () => {
  const renderer = rendererMock();
  const scene = new THREE.Scene();
  const background = new THREE.Color(0x203040);
  scene.background = background;
  const actor = new THREE.Group();
  const avatarRoot = new THREE.Group();
  actor.add(avatarRoot);
  scene.add(actor);
  const world = new THREE.Group();
  const worldObject = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  world.add(worldObject);
  scene.add(world);
  const light = new THREE.DirectionalLight();
  scene.add(light);

  let rendered = false;
  const preview = createFacePreview({
    renderer, scene, actor, avatar: { root: avatarRoot }, rig: () => null, height: () => 1.7,
    render() {
      rendered = true;
      assert.equal(scene.background, null);
      assert.equal(renderer.autoClear, false);
      assert.equal(renderer.getClearAlpha(), 0.75);
      assert.equal(avatarRoot.visible, true);
      assert.equal(world.visible, false);
      assert.equal(light.visible, true);
    }
  });

  preview.toggle();
  preview.render();

  assert.equal(rendered, true);
  assert.equal(scene.background, background);
  assert.equal(renderer.autoClear, true);
  assert.equal(renderer.getClearAlpha(), 0.75);
  assert.equal(renderer.getDepthClearCount(), 1);
  assert.deepEqual(renderer.currentClearColor().getHex(), 0x345678);
  assert.equal(world.visible, true);
  assert.equal(worldObject.visible, true);
  assert.equal(avatarRoot.visible, true);
  assert.deepEqual(renderer.currentViewport(), [2, 3, 790, 590]);
  assert.deepEqual(renderer.currentScissor(), [4, 5, 700, 500]);
  preview.dispose();
});
