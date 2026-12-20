// 1人称視点でも自分の顔を確認できる、小さなセルフィービュー。
// メインの描画後に同じ WebGLRenderer の一部領域へ別カメラで描画する。
// Webカメラや追加の WebGL コンテキストは使わない。
import * as THREE from 'three';
import { loadPref, savePref } from '../prefs.js';

export function createFacePreview({
  renderer,
  scene,
  actor,
  avatar,
  rig,
  height,
  firstPerson,
  render,
  prefKey = 'face-preview'
}) {
  const state = {
    enabled: loadPref(prefKey, false, (value) => typeof value === 'boolean')
  };
  const element = document.createElement('div');
  element.setAttribute('aria-label', 'Self view');
  Object.assign(element.style, {
    display: 'none',
    position: 'fixed',
    top: '16px',
    right: '16px',
    width: '152px',
    height: '152px',
    boxSizing: 'border-box',
    border: '2px solid rgba(255,255,255,.9)',
    borderRadius: '14px',
    background: 'rgba(15,23,42,.18)',
    boxShadow: '0 3px 16px rgba(0,0,0,.35)',
    pointerEvents: 'none',
    zIndex: '30'
  });
  document.body.appendChild(element);

  const camera = new THREE.PerspectiveCamera(36, 1, 0.01, 5);
  const size = new THREE.Vector2();
  const viewport = new THREE.Vector4();
  const scissor = new THREE.Vector4();
  const face = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const cameraPosition = new THREE.Vector3();
  const visibility = [];
  const keep = new Set();
  const avatarObjects = new Set();

  function updateCamera() {
    const faceBone = rig()?.head?.bone;
    if (faceBone?.isObject3D) {
      faceBone.getWorldPosition(face);
      face.y += height() * 0.05;
    } else {
      face.copy(actor.position);
      face.y += height() * 0.9;
    }
    actor.getWorldDirection(forward).normalize();
    cameraPosition.copy(face).addScaledVector(forward, 0.62);
    cameraPosition.y += 0.025;
    camera.position.copy(cameraPosition);
    camera.lookAt(face);
    camera.updateMatrixWorld();
  }

  function isolateAvatar() {
    keep.clear();
    avatarObjects.clear();
    if (!avatar.root) return false;

    avatar.root.traverse((object) => avatarObjects.add(object));
    for (let node = avatar.root; node; node = node.parent) keep.add(node);
    scene.traverse((object) => {
      if (!object.isLight) return;
      for (let node = object; node; node = node.parent) keep.add(node);
    });

    visibility.length = 0;
    scene.traverse((object) => {
      visibility.push([object, object.visible]);
      object.visible = keep.has(object) || avatarObjects.has(object);
    });
    return true;
  }

  function restoreVisibility() {
    for (const [object, visible] of visibility) object.visible = visible;
    visibility.length = 0;
  }

  function draw() {
    if (!state.enabled || !firstPerson() || !avatar.root) {
      element.style.display = 'none';
      return;
    }
    element.style.display = 'block';
    const canvas = renderer.domElement;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const width = Math.min(152, rect.width * 0.32);
    const heightPx = width;
    element.style.width = `${width}px`;
    element.style.height = `${heightPx}px`;
    const left = Math.max(0, rect.right - width - 16);
    const top = Math.max(0, rect.top + 16);
    const x = left - rect.left;
    const y = rect.height - (top - rect.top) - heightPx;
    if (y < 0) return;

    renderer.getSize(size);
    const scaleX = size.x / rect.width;
    const scaleY = size.y / rect.height;
    const px = Math.round(x * scaleX);
    const py = Math.round(y * scaleY);
    const pw = Math.round(width * scaleX);
    const ph = Math.round(heightPx * scaleY);

    renderer.getViewport(viewport);
    renderer.getScissor(scissor);
    const wasScissorTest = renderer.getScissorTest();
    const previousTarget = renderer.getRenderTarget();
    const previousAutoClear = renderer.autoClear;

    if (!isolateAvatar()) return;
    try {
      avatar.root.visible = true;
      updateCamera();
      renderer.setRenderTarget(null);
      renderer.setScissorTest(true);
      renderer.setViewport(px, py, pw, ph);
      renderer.setScissor(px, py, pw, ph);
      renderer.autoClear = true;
      render(camera);
    } finally {
      restoreVisibility();
      renderer.setRenderTarget(previousTarget);
      renderer.setViewport(viewport);
      renderer.setScissor(scissor);
      renderer.setScissorTest(wasScissorTest);
      renderer.autoClear = previousAutoClear;
    }
  }

  function toggle() {
    state.enabled = !state.enabled;
    savePref(prefKey, state.enabled);
    if (!state.enabled) element.style.display = 'none';
    return state.enabled;
  }

  function dispose() {
    element.remove();
  }

  return { state, toggle, render: draw, dispose };
}
