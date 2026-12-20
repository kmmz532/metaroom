// 自分の顔をHUDの右上へ直接表示するFace Mirror。
// アバター以外を一時的に隠し、同じWebGLRendererの一部領域へ透明背景で描画する。
// Webカメラ・追加のWebGLコンテキスト・装飾用DOMは使わない。
import * as THREE from 'three';
import { loadPref, savePref } from '../prefs.js';

const PREVIEW_SIZE = 152;
const PREVIEW_MARGIN = 16;

export function createFacePreview({
  renderer,
  scene,
  actor,
  avatar,
  rig,
  height,
  render,
  prefKey = 'face-preview'
}) {
  const state = {
    enabled: loadPref(prefKey, false, (value) => typeof value === 'boolean')
  };

  const camera = new THREE.PerspectiveCamera(36, 1, 0.01, 5);
  const size = new THREE.Vector2();
  const viewport = new THREE.Vector4();
  const scissor = new THREE.Vector4();
  const face = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const actorForward = new THREE.Vector3();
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
    actor.getWorldDirection(actorForward).normalize();
    if (faceBone?.isObject3D) {
      // 頭の向きも反映する。1人称の上下視線や、アバター固有の首の角度に追従する。
      faceBone.getWorldDirection(forward).normalize();
      if (forward.dot(actorForward) < 0) forward.negate();
      if (forward.lengthSq() < 0.5) forward.copy(actorForward);
    } else {
      forward.copy(actorForward);
    }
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
    if (!state.enabled || !avatar.root) return;
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const width = Math.min(PREVIEW_SIZE, rect.width * 0.32);
    const heightPx = width;
    const left = Math.max(0, rect.right - width - PREVIEW_MARGIN);
    const top = Math.max(0, rect.top + PREVIEW_MARGIN);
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
    const previousBackground = scene.background;
    const previousClearColor = renderer.getClearColor(new THREE.Color());
    const previousClearAlpha = renderer.getClearAlpha();

    if (!isolateAvatar()) return;
    try {
      avatar.root.visible = true;
      updateCamera();
      // Face Mirrorは背景なし。透明領域にアバターだけを合成する。
      scene.background = null;
      renderer.setClearColor(previousClearColor, 0);
      renderer.setRenderTarget(null);
      renderer.setScissorTest(true);
      renderer.setViewport(px, py, pw, ph);
      renderer.setScissor(px, py, pw, ph);
      renderer.autoClear = true;
      render(camera);
    } finally {
      restoreVisibility();
      scene.background = previousBackground;
      renderer.setClearColor(previousClearColor, previousClearAlpha);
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
    return state.enabled;
  }

  function dispose() {
    state.enabled = false;
  }

  return { state, toggle, render: draw, dispose };
}
