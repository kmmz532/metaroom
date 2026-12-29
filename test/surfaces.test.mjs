import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { bevelledBox, cushionGeometry, turnedGeometry } from '../src/shapes.js';
import { SURFACE_KINDS, slopeUV, surfaceColor, surfaceMaterial, surfaceMesh, surfaceUV } from '../src/surfaces.js';

const tiled = (tile, grain) => ({ userData: { surface: { kind: 'test', tile, grain } } });
// The span of the UVs over the vertices that pass.
function span(geometry, pass = () => true) {
  const { uv } = geometry.attributes;
  const box = new THREE.Box2();
  for (let i = 0; i < uv.count; i++) if (pass(i)) box.expandByPoint(new THREE.Vector2(uv.getX(i), uv.getY(i)));
  return box.getSize(new THREE.Vector2()).toArray().map((v) => Math.round(v * 1000) / 1000);
}

test('every box shows a surface at the same scale, with the grain along its longer side', () => {
  const front = (i) => i >= 16 && i < 20;
  assert.deepEqual(span(surfaceUV(bevelledBox(2, 1, 0.5), tiled([0.5, 0.5])), front), [4, 2]);
  assert.deepEqual(span(surfaceUV(bevelledBox(2, 0.5, 0.5), tiled([1, 0.25], true)), front), [2, 2]);
  assert.deepEqual(span(surfaceUV(bevelledBox(0.5, 2, 0.5), tiled([1, 0.25], true)), front), [2, 2]);
});

test('turned parts close the pattern, and cushions and roofs keep real sizes', () => {
  const ring = surfaceUV(turnedGeometry([[1, 0], [1, 0.5], [0.5, 0.5]], 32), tiled([0.5, 0.5]));
  assert.deepEqual(span(ring), [13, 2]);
  const [u] = span(surfaceUV(cushionGeometry(1, 0.2, 1), tiled([0.1, 0.1])));
  assert.ok(Math.abs(u - 10) < 0.5);
  const roof = slopeUV(new THREE.CylinderGeometry(0.15, 4.1, 1.25, 4), 2);
  assert.equal(roof.index.count, roof.attributes.position.count);
  assert.ok([...roof.attributes.uv.array].every(Number.isFinite));
});

// 画像の中身を持たない画面の模擬
function withDocument(run) {
  const previous = globalThis.document;
  const image = () => ({ data: [] });
  const known = { createRadialGradient: () => ({ addColorStop() {} }), getImageData: image, createImageData: image };
  const context = new Proxy({}, { get: (_, name) => known[name] ?? (() => {}), set: () => true });
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  try { return run(); } finally { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; }
}

test('名前で質感を選び、同じ質感の画像は共有する。色を変えても、暗くなる分の補いは残る', () => withDocument(() => {
  const first = surfaceMaterial('tile', { color: 0xffffff }), second = surfaceMaterial('tile', { color: 0x204060, opacity: 0.5, transparent: true });
  assert.equal(first.map, second.map);
  assert.ok(first.normalMap && first.roughnessMap);
  assert.equal(second.opacity, 0.5);
  assert.equal(first.color.r, first.userData.surface.gain);
  surfaceColor(second, 0xffffff);
  assert.ok(second.color.equals(first.color));
  const mesh = surfaceMesh(new THREE.BoxGeometry(1.2, 0.6, 0.6), first);
  assert.equal(mesh.material, first);
  assert.deepEqual(span(mesh.geometry, (i) => i >= 16 && i < 20), [2, 1], '15 cm のタイルが、1.2 m に8枚並ぶ');
  for (const kind of SURFACE_KINDS) assert.ok(surfaceMaterial(kind).map, kind);
}));

test('知らない質感と、質感のない材質は理由を付けて断る', () => withDocument(() => {
  assert.throws(() => surfaceMaterial('marble'), /marble.*tile/);
  assert.throws(() => surfaceMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()), /surfaceMaterial/);
  assert.throws(() => surfaceMesh(new THREE.BoxGeometry(), surfaceMaterial('tile'), { color: 1 }), /材質に指定/);
}));

test('並べた箱の模様は、継ぎ目でつながる', () => {
  const material = surfaceMaterial('floorTile');
  const [size] = material.userData.surface.tile;
  const uAt = (width, x, edge) => { // 上の面で、x = edge の辺の u
    const { attributes: { position, normal, uv } } = surfaceUV(new THREE.BoxGeometry(width, 0.2, 3), material, [x, 0, 0]);
    for (let i = 0; i < uv.count; i++) if (normal.getY(i) === 1 && Math.abs(position.getX(i) + x - edge) < 1e-6) return uv.getX(i);
  };
  const left = uAt(3.1, 0, 1.55), right = uAt(1.7, 1.55 + 0.85, 1.55);
  assert.ok(Math.abs(left - right) < 1e-5);
  assert.ok(Math.abs(left - 1.55 / size) < 1e-5);
});
