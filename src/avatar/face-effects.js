import { EXPRESSION_PARTS } from '@metaroom/avatar/avatar-expression-state.js';

// Use the same part list for the editor, local expression mixing and shared VRM rigs.
// The VRM still has to supply the corresponding expression to expose a slider.
for (const [id, group] of [['blush', 'complexion'], ['pale', 'complexion'], ['sweat', 'accents']]) {
  if (!EXPRESSION_PARTS.some((part) => part.id === id)) EXPRESSION_PARTS.push({ id, vrm: id, group });
}
