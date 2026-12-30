// The subway entrance: a roof over real stairs that lead down to the ticket hall of another world.
import * as THREE from 'three';
import { surface } from 'metaroom/surfaces.js';
import { onSite } from './destinations.js';
import { GATE_SITES } from './gate-sites.js';
import { masonryMaterial, material } from './materials.js';
import { STAIRWELL } from './stairwell-site.js';
import { LINE, STATION_SIGNS } from './station-signs.js';
import { stationStairs } from './station-stairs.js';

// Returns the doors of the ticket hall and night(share), which brightens the lamps.
export function station(kit, m) {
  const site = GATE_SITES.station, at = onSite(kit, site), { width, depth } = site, front = STAIRWELL.front;
  const stone = masonryMaterial('stone', 0xb9b4a8), steel = surface(material(0x59636a, { roughness: 0.4, metalness: 0.4 }), 'steel');
  const green = material(new THREE.Color(LINE).getHex(), { roughness: 0.5 });
  const middle = front - depth / 2, wall = 1, high = 3.28, low = 1.75;
  const frosted = material(0xd7e6e2, { emissive: 0xcfe6df, emissiveIntensity: 0.28, roughness: 0.2 });
  frosted.userData.pane = true;

  // Side walls: stone up to the rail, then frosted glass cut to the slope of the roof.
  const rise = high - low, side = kit.geometry('station-side', () => {
    const shape = new THREE.Shape([[0, wall], [depth, wall], [depth, low], [0, high]].map(p => new THREE.Vector2(...p)));
    return new THREE.ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: false }).rotateY(Math.PI / 2);
  });
  for (const s of [-1, 1]) {
    const x = s * (width / 2 - 0.1);
    at.box(x + s * 0.03, wall / 2, middle, 0.14, wall, depth, stone);
    at.box(x + s * 0.03, 0.05, middle, 0.24, 0.1, depth + 0.1, m.edge);
    at.box(x + s * 0.105, 0.72, middle, 0.02, 0.2, depth - 0.02, green);
    at.mesh(side, frosted, x - 0.03, 0, front);
    at.box(x, wall + 0.03, middle, 0.26, 0.06, depth + 0.04, steel);
    for (let i = 0; i <= 5; i++) {
      const top = high - rise * i / 5;
      at.box(x, (wall + top) / 2, front - depth * i / 5 + (i === 5 ? 0.02 : i === 0 ? -0.04 : 0), 0.1, top - wall, 0.08, steel);
    }
    // The posts of the entrance, with a lamp on each.
    at.box(x, 1.55, front + 0.08, 0.24, 3.1, 0.16, steel);
    at.box(x, 2.35, front + 0.2, 0.12, 0.34, 0.1, m.glow);
    at.solid(x, front + 0.08, 0.24, 0.16);
    at.solid(x, middle, 0.24, depth);
  }
  at.box(0, 3.02, front + 0.08, width - 0.44, 0.16, 0.16, steel);
  // The end wall stands on the ground that covers the landing.
  at.box(0, (low + 0.1) / 2, front - depth - 0.06, width - 0.1, low - 0.1, 0.16, stone);
  at.solid(0, front - depth - 0.06, width, 0.16, { minY: -STAIRWELL.slab });
  // The roof overhangs the entrance.
  const slope = Math.atan2(rise, depth), reach = 0.75, length = Math.hypot(rise, depth) + reach + 0.2;
  at.box(0, (high + low) / 2 + 0.09 + (reach - 0.2) / 2 * Math.sin(slope), middle + (reach - 0.2) / 2 * Math.cos(slope), width + 0.35, 0.1, length, steel, [-slope, 0, 0]);

  // The name board over the entrance, and the line's mark on a pole.
  const face = front + 0.72, y = 3.72;
  at.box(0, y, face - 0.07, 3.3, 0.56, 0.12, steel);
  at.mesh(new THREE.PlaneGeometry(3.2, 0.5), STATION_SIGNS.board(), 0, y, face - 0.004);
  const mark = STATION_SIGNS.mark(), px = width / 2 + 0.55, pz = front + 0.4;
  at.tube(px, 1.55, pz, 0.045, 3.1, steel);
  at.box(px, 3.35, pz, 0.68, 0.68, 0.14, steel);
  for (const s of [-1, 1]) at.mesh(new THREE.PlaneGeometry(0.6, 0.6), mark, px, 3.35, pz + s * 0.074, [0, s < 0 ? Math.PI : 0, 0]);
  at.round(px, pz, 0.08, { height: 3.7 });
  return stationStairs(kit, at, { steel, green });
}
