// The stairs of the subway entrance, on the axes of GATE_SITES.station (z towards the visitor, metres).
import { GARDEN } from './garden-origin.js';
import { GATE_SETBACK, GATE_SITES } from './gate-sites.js';

const front = -GATE_SETBACK, rise = 0.12, run = 0.28, steps = 23, top = front - 0.14;
const floor = -rise * steps, foot = top - run * (steps - 1), door = foot - 2.7;
export const STAIRWELL = Object.freeze({
  half: 1.38,                                  // from the middle to the tiles
  front, top, foot, door, back: door - 2,      // the doorstep, the first step, the landing, the ticket hall's doors and its far wall
  rise, run, steps, floor,
  open: front - GATE_SITES.station.depth,      // the ground covers the stairs from here on
  slab: 0.2, ceiling: -0.24
});

// The height of the line through the feet of the steps.
export const stairLine = z => Math.max(floor, Math.min(0, -rise - (top - z) / run * rise));

// A world position on the site's axes, or null away from the stairs.
export function inStairwell({ x, y, z }) {
  const { x: sx, z: sz, yaw } = GATE_SITES.station, dx = x - GARDEN.x - sx, dz = z - GARDEN.z - sz;
  return { x: dx * Math.cos(yaw) - dz * Math.sin(yaw), y, z: dx * Math.sin(yaw) + dz * Math.cos(yaw) };
}
const { half, back, open, ceiling } = STAIRWELL;
export const isUnderground = ({ x, y, z }) => y < -0.05 && x > -half - 0.3 && x < half + 0.3 && z < front && z > back;

// What limits a visitor's head and the camera below the ground.
export function stairwellCeiling(position) {
  const at = inStairwell(position);
  return isUnderground(at) && at.z < open + 0.3 ? ceiling : Infinity;
}
const clear = ({ x, y, z }) => {
  if (z > front) return y > 0.1;
  if (Math.abs(x) > half - 0.12 || z < back + 0.1 || y < stairLine(z) + 0.2) return false;
  return y < (z > open + 0.1 ? 1.6 : ceiling - 0.08);
};
// Pulls the camera towards the head until nothing of the stairwell is between them.
export function clampStairwellCamera(camera, head, feet, pitch) {
  if (!isUnderground(inStairwell(feet))) return camera;
  // The height before it was cut at the feet's level.
  camera.y = head.y + Math.hypot(camera.x - head.x, camera.z - head.z) * Math.tan(Math.max(-1.4, Math.min(1.4, pitch)));
  const point = head.clone(), steps = 32;
  let near = 0;
  while (near < steps && clear(inStairwell(point.lerpVectors(head, camera, (near + 1) / steps)))) near++;
  return camera.lerpVectors(head, camera, near / steps);
}
