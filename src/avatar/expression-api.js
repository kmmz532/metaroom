// Public facade for avatar expression state. Keep this module in the same bundle as
// createPlayer so script-tag plugins can access the exact state used by the player.
export {
  adjustableExpressions,
  availableExpressions,
  CUSTOM_EXPRESSION,
  getActiveExpression,
  getCustomExpression,
  setCustomExpression,
  setExpression
} from '@metaroom/avatar/avatar-expression-state.js';
