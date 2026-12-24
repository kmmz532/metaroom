// Node-safe public entry for the logical World layer (no Three.js / DOM).
// Creators import from 'metaroom/world' instead of internal file paths.
export { Component, EntityObject } from './entity/entity-object.js';
export { WorldRuntime } from './world-runtime.js';
export { createWorldHost, createWorldReplica } from './world-sharing.js';
export { createWorldSharingEndpoint, WORLD_SHARING_MESSAGES } from './world-sharing-endpoint.js';
export { createDestinationRegistry, createTransition, destinationKey } from './destination.js';
export { checkPlacement, poseBlocker, auditColliderHeights } from './placement.js';
export { attach, createAttachment } from './attachment.js';
export { WorldGroupRegistry, normalizeGroupTransform } from './world-groups.js';
