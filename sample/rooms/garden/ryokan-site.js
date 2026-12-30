// Garden-local dimensions of the ryokan. Behind the sliding doors, a hall of the given half width and depth.
export const RYOKAN_SITE = Object.freeze({
  x: 13, z: -34, width: 14, depth: 9, returnZ: -26.7,
  hall: Object.freeze({ half: 1.45, depth: 1.7, height: 2.5 })
});

// Raised stone step outside the entrance. Its front edge meets, but does not
// overlap, the wooden threshold's rear edge. It lies on the porch floor, whose top is at 0.12.
export const RYOKAN_PORCH_STEP = Object.freeze({
  width: 3.2,
  depth: 0.7,
  y: 0.175,
  height: 0.11
});
