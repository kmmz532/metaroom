import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { keepOffscreen, releaseStaleContexts } from '../src/context-release.js';

// Three.jsと同じく、Contextごとに別の関数で同じ中身の処理を登録する
const createContext = () => { const state = {}; return function onDispose() { return state; }; };

test('Contextを作り直しても、Three.jsの古い登録は残らず、アプリの登録は呼ばずに残す', () => {
  const texture = new THREE.Texture(), geometry = new THREE.BufferGeometry();
  const material = new THREE.MeshBasicMaterial({ map: texture });
  const mesh = new THREE.Mesh(geometry, material), scene = new THREE.Scene();
  scene.add(mesh);
  const target = keepOffscreen(new THREE.WebGLRenderTarget(1, 1));
  let disposed = 0;
  texture.addEventListener('dispose', () => { disposed++; });
  const resources = [texture, geometry, material, mesh, target];
  let handler;
  for (let i = 0; i < 5; i++) {
    handler = createContext();
    for (const resource of resources) resource.addEventListener('dispose', handler);
    releaseStaleContexts(scene);
  }
  const counts = resources.map((resource) => resource._listeners.dispose.length);
  assert.deepEqual(counts, [2, 1, 1, 1, 2]);
  for (const resource of resources) assert.ok(resource.hasEventListener('dispose', handler), '今のContextの登録は残る');
  assert.equal(disposed, 0);
  texture.dispose();
  assert.equal(disposed, 1);
});
