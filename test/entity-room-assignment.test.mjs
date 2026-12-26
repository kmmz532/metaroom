import assert from 'node:assert/strict';
import test from 'node:test';
import { EntityObject } from '../src/world/entity/entity-object.js';
import { EntityWorld } from '../src/world/entity/entity-world.js';

class Box extends EntityObject {}

test('置かれていない EntityObject の setRoom は、指定を黙って捨てずに断る', () => {
  const box = new Box();
  assert.throws(() => box.setRoom('hall'), /置かれていない/);
  const world = new EntityWorld();
  world.add('box', box, { room: 'hall' });
  assert.equal(box.room, 'hall');
});

test('EntityObject が使う名前を操作に付けると、置いた時点で理由を示して断る', () => {
  class Hook extends EntityObject {
    static actions = { attach: {} };
    attach() {}
  }
  assert.throws(() => new EntityWorld().add('hook', new Hook()), /操作 attach は、EntityObject が使う名前/);
});
