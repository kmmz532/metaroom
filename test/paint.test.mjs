import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPaint } from '../src/plugins/paint/paint.js';

test('届いた絵を描き、読み込み中に新しい絵が届いたら古い絵は描かない', () => {
  const images = [];
  const drawn = [];
  const original = globalThis.Image;
  globalThis.Image = class {
    width = 4;
    height = 4;
    constructor() {
      images.push(this);
    }
  };
  try {
    const board = {
      width: 4,
      height: 4,
      getContext: () => ({ getImageData: () => ({}), drawImage: (img) => drawn.push(img.src) }),
      toDataURL: () => 'initial'
    };
    const texture = { image: board };
    const paint = createPaint({ texture, t: (key) => key });
    paint.apply('first');
    paint.apply('second');
    assert.equal(paint.read(), 'second');
    images[1].onload();
    images[0].onload();
    assert.deepEqual(drawn, ['second']);
    assert.equal(texture.needsUpdate, true);
  } finally {
    globalThis.Image = original;
  }
});
