// Where the portals of the garden stand, in garden-local coordinates. yaw is the side visitors
// arrive at (0 faces +Z). width and depth describe the building behind the gate, on its local axes.
export const GATE_SITES = Object.freeze({
  lobby: { x: 0, z: 23.5, yaw: Math.PI, width: 8, depth: 2.6 },
  'ai-test': { x: -16.6, z: 0, yaw: Math.PI / 2, width: 6.8, depth: 4.8 },
  'fambia-factory': { x: -18.1, z: -25, yaw: Math.PI / 2, width: 8, depth: 4.8 },
  clubroom: { x: 3, z: -23.5, yaw: 0, width: 4.4, depth: 3 },
  station: { x: -11.4, z: 19.5, yaw: Math.PI / 2, width: 3.2, depth: 5.2 }
});
// The front wall stands this far behind the gate.
export const GATE_SETBACK = 0.4;

// A point of a site's local axes (right, forward) in garden-local coordinates.
export const sitePoint = ({ x, z, yaw }, right, forward) => ({
  x: x + right * Math.cos(yaw) + forward * Math.sin(yaw),
  z: z - right * Math.sin(yaw) + forward * Math.cos(yaw)
});
