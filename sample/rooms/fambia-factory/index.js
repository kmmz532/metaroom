import * as THREE from 'three';

export const FAMBIA_FACTORY_AREA = 'fambia-factory';
export const FAMBIA_FACTORY_ORIGIN = { x: 116, z: -40 };
export const FAMBIA_FACTORY_BOUNDS = {
  minX: FAMBIA_FACTORY_ORIGIN.x - 12,
  maxX: FAMBIA_FACTORY_ORIGIN.x + 12,
  minZ: FAMBIA_FACTORY_ORIGIN.z - 12,
  maxZ: FAMBIA_FACTORY_ORIGIN.z + 12
};
// The gate opens into the factory (+Z).
export const FAMBIA_FACTORY_GATE = { x: FAMBIA_FACTORY_ORIGIN.x, z: FAMBIA_FACTORY_BOUNDS.minZ + 0.7 };

export function installFambiaFactory(app) {
  const { scene, host } = app;
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);

  const origin = FAMBIA_FACTORY_ORIGIN;
  const colliders = [];
  const material = (color, options = {}) => new THREE.MeshStandardMaterial({
    color, roughness: 0.72, metalness: 0.18, ...options
  });
  const concrete = material(0x68747a);
  const dark = material(0x26343a);
  const steel = material(0x9baeb2, { metalness: 0.68, roughness: 0.32 });
  const amber = material(0xf0a43b, { emissive: 0x7a3b08, emissiveIntensity: 0.35 });

  function box(x, y, z, width, height, depth, mat) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  // A compact, walkable entrance hall. Production machinery and game systems are added incrementally.
  box(origin.x, -0.08, origin.z, 24, 0.16, 24, concrete);
  colliders.push({
    minX: FAMBIA_FACTORY_BOUNDS.minX, maxX: FAMBIA_FACTORY_BOUNDS.maxX,
    minZ: FAMBIA_FACTORY_BOUNDS.minZ, maxZ: FAMBIA_FACTORY_BOUNDS.maxZ,
    topY: 0
  });

  // Open front for the portal; side and rear frames define the first factory footprint.
  for (const x of [origin.x - 11.7, origin.x + 11.7]) {
    box(x, 1.8, origin.z, 0.6, 3.6, 24, dark);
    colliders.push({ minX: x - 0.3, maxX: x + 0.3, minZ: origin.z - 12, maxZ: origin.z + 12 });
    for (const z of [origin.z - 10, origin.z, origin.z + 10]) {
      box(x, 3.75, z, 0.9, 0.18, 0.9, steel);
    }
  }
  box(origin.x, 1.8, origin.z + 11.7, 24, 3.6, 0.6, dark);
  colliders.push({
    minX: origin.x - 12, maxX: origin.x + 12,
    minZ: origin.z + 11.4, maxZ: origin.z + 12
  });

  // A simple overhead gantry and a marked receiving pad establish the industrial theme.
  box(origin.x, 3.55, origin.z - 8.5, 20, 0.22, 0.28, steel);
  for (const x of [origin.x - 9.5, origin.x + 9.5]) {
    box(x, 1.8, origin.z - 8.5, 0.22, 3.6, 0.22, steel);
  }
  box(origin.x, 0.025, origin.z + 5, 7, 0.05, 4, amber);
  for (const x of [-2.8, 2.8]) {
    box(origin.x + x, 0.04, origin.z + 5, 0.08, 0.06, 3.7, dark);
  }

  const light = new THREE.PointLight(0xffc36b, 3.5, 18, 2);
  light.position.set(origin.x, 3.2, origin.z - 5);
  group.add(light);

  host.registries.register('area', FAMBIA_FACTORY_AREA, {
    bounds: FAMBIA_FACTORY_BOUNDS,
    group,
    colliders: () => colliders,
    supports: () => colliders.filter(box => box.topY !== undefined)
  });
  return { group, colliders };
}
