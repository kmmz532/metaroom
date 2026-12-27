// Node-safe public entry for the logical World layer (no Three.js / DOM).
// Creators import from 'metaroom/world' instead of internal file paths.
export { StaticObject, WorldObject } from './world-object.js';
export { Component, EntityObject } from './entity/entity-object.js';
export { EntityWorld } from './entity/entity-world.js';
export { createDestinationRegistry, createTransition, destinationKey } from './destination.js';
export { checkPlacement, poseBlocker, auditColliderHeights } from './placement.js';
export { auditPlacements, warnPlacements } from './placement-audit.js';
export { attach, createAttachment } from './attachment.js';
