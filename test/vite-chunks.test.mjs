import assert from 'node:assert/strict';
import test from 'node:test';
import { libraryChunks } from '../src/vite/chunks.js';

test('three.js と three-vrm だけを別のファイルに分ける', () => {
  assert.equal(libraryChunks('/app/node_modules/three/build/three.module.js'), 'three');
  assert.equal(libraryChunks('C:\\app\\node_modules\\@pixiv\\three-vrm\\lib\\three-vrm.module.js'), 'three');
  assert.equal(libraryChunks('/app/node_modules/three/examples/jsm/loaders/FBXLoader.js'), undefined);
  assert.equal(libraryChunks('/app/src/main.js'), undefined);
});
