// Shared sample-game mechanics. Importing this API does not install Night Hotel,
// construct a world, register controls or import its state machine.
export { createStamina, EXHAUSTION_ACTION, EXHAUSTION_SECONDS } from './stamina.js';
export { createHostWatch } from './connection-watch.js';
export { failureFrame, renderFailureFrame } from './failure-sequence.js';
export { createHorrorInstruction } from './hud.js';
export { createInventorySlots, registerSlotKeys } from './inventory-slots.js';
export { createStaminaMeter } from './stamina-meter.js';
export { createStateChannel } from './state-channel.js';
export { createHotelTouchUi } from './touch-ui.js';
export { createHotelSound } from './sound.js';
export { element, tabbedView, modeTable, slotGrid, resultBody, resultActions } from './views.js';
export { createStageActor, hearFrom } from './stage-actor.js';
export { createRoomCamera } from './room-camera.js';
export { createSpectatorView } from './spectator-view.js';
export { fearLevel, anxiousGaze, fearAction, fearPose, createFearExpression } from './fear.js';
export { ease, exhaustionAction, playExhaustion } from './exhaustion.js';
export { assistProgress, clearApproach, resolvedApproach, directAssist, shortApproach } from './interaction-assist.js';
export { createCheckpointStore } from './checkpoint-store.js';
export { HORROR_DIFFICULTIES, horrorTiming, wrongDoorPenalty } from './difficulty.js';
