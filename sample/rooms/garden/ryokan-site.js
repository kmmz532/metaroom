// Garden-local dimensions of the ryokan. The gate stands on the porch step at entranceZ, gateY above the ground.
export const RYOKAN_SITE = Object.freeze({
  x: 13, z: -34, width: 14, depth: 9, entranceZ: -28.65, gateY: 0.23, returnZ: -26.7
});

// Raised stone step outside the entrance. Its front edge meets, but does not
// overlap, the wooden threshold's rear edge.
export const RYOKAN_PORCH_STEP = Object.freeze({
  width: 3.2,
  depth: 0.7,
  y: 0.18,
  height: 0.1
});
