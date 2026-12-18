// The fountain's water loop: louder near the basin, panned towards it and silent outside the garden.
import * as THREE from 'three';

const NAME = 'garden/fountain';
const NEAR = 2.5, FAR = 20;

export function fountainLevel(distance) {
  const t = THREE.MathUtils.clamp((FAR - distance) / (FAR - NEAR), 0, 1);
  return 0.5 * t * t;
}

// source: world position; audio(): the audio plugin (installed later, possibly absent);
// camera: the listener; active(): whether the garden is being visited.
export function createFountainSound({ source, url, audio, camera, active }) {
  const right = new THREE.Vector3(), at = new THREE.Vector3();
  let loop = null;
  return function update() {
    const player = active() && audio();
    at.setFromMatrixPosition(camera.matrixWorld);
    const dx = source.x - at.x, dz = source.z - at.z;
    const distance = Math.hypot(dx, dz);
    const gain = player ? fountainLevel(distance) : 0;
    if (gain <= 0) {
      loop?.stop(0.6);
      loop = null;
      return;
    }
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    // Centred when standing at the basin, so the sound does not jump from ear to ear.
    const pan = THREE.MathUtils.clamp((dx * right.x + dz * right.z) / Math.max(distance, 4), -1, 1) * 0.7;
    const level = { gain: Math.round(gain * 200) / 200, pan: Math.round(pan * 50) / 50 };
    if (loop) loop.set(level);
    else {
      player.addEffect(NAME, { url });
      loop = player.playLoop(NAME, { ...level, fade: 1 });
    }
  };
}
