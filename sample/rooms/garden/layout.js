export const WALKWAYS = [
  { id: 'central', x: 0, z: 0, width: 4, depth: 48 },
  { id: 'west-ring', x: -20, z: 0, width: 2.4, depth: 37.6 },
  { id: 'east-ring', x: 20, z: 0, width: 2.4, depth: 37.6 },
  { id: 'north-ring', x: 0, z: -20, width: 42, depth: 2.4 },
  { id: 'south-ring', x: 0, z: 20, width: 42, depth: 2.4 }
];

export function walkwayConflicts(colliders, origin, clearance = 0.3) {
  return WALKWAYS.flatMap(path => {
    const x = origin.x + path.x;
    const z = origin.z + path.z;
    return colliders.filter(box =>
      box.minX < x + path.width / 2 + clearance &&
      box.maxX > x - path.width / 2 - clearance &&
      box.minZ < z + path.depth / 2 + clearance &&
      box.maxZ > z - path.depth / 2 - clearance
    ).map(box => ({ path: path.id, box }));
  });
}
