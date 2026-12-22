import assert from 'node:assert/strict';
import test from 'node:test';
import { createToast } from '../src/ui/toast.js';

function createElement() {
  const attributes = new Map();
  const classes = new Set(['hidden']);
  return {
    attributes,
    classes,
    textContent: '',
    setAttribute(name, value) {
      attributes.set(name, value);
    },
    classList: {
      add(name) { classes.add(name); },
      remove(name) { classes.delete(name); }
    }
  };
}

test('toast announces messages politely to assistive technology', () => {
  const element = createElement();
  const showToast = createToast(element);

  assert.equal(element.attributes.get('role'), 'status');
  assert.equal(element.attributes.get('aria-live'), 'polite');
  assert.equal(element.attributes.get('aria-atomic'), 'true');

  showToast('Saved', 60_000);
  assert.equal(element.textContent, 'Saved');
  assert.equal(element.classes.has('hidden'), false);

  assert.equal(showToast.dispose(), true);
  assert.equal(element.classes.has('hidden'), true);
  assert.equal(showToast.dispose(), false);
});

test('disposed toast ignores later messages', () => {
  const element = createElement();
  const showToast = createToast(element);
  showToast.dispose();

  showToast('This should not appear');

  assert.equal(element.textContent, '');
  assert.equal(element.classes.has('hidden'), true);
});
