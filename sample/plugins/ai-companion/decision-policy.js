// Autonomous game decisions have a separate latency budget from conversation.
export const DECISION_POLICIES = ['fast', 'bounded', 'deep'];

export function decisionBudget(policy, mode, canThink, danger) {
  const directTokens = mode === 'choice' ? 8 : 24;
  if (danger) return { reasoning: false, maxNewTokens: mode === 'json' ? 24 : 16, timeoutMs: 5000, retry: false };
  if (canThink && policy === 'bounded') return { reasoning: true, maxNewTokens: 96, timeoutMs: 15000, retry: true };
  if (canThink && policy === 'deep') return { reasoning: true, maxNewTokens: 384, timeoutMs: 35000, retry: true };
  return { reasoning: false, maxNewTokens: directTokens, timeoutMs: 10000, retry: false };
}

// Validate the snapshot against current, observable game state. A valid response
// is not a guarantee that the movement/interaction will succeed.
export function decisionContextRejection(request, current, now = performance.now(), queued = false) {
  if (!request || !current) return 'game-ended';
  if (request.run !== current.run) return 'run-changed';
  if (request.room !== current.room) return 'room-changed';
  if (current.terminal || current.down) return 'not-playing';
  if (!current.auto) return 'auto-disabled';
  if (current.chase) return 'chase-started';
  if (Boolean(request.facts.danger) !== Boolean(current.danger)) return 'danger-changed';
  if (current.hidden) return 'already-hidden';
  if (request.id !== current.revision) return 'superseded';
  if (!request.facts.danger) {
    if (current.order !== 'follow') return 'order-changed';
    if (current.opening) return 'door-opening';
    if (Boolean(request.facts.solo) !== Boolean(current.solo)) return 'companion-changed';
    if (request.facts.keyFound !== current.keyFound) return 'key-state-changed';
  }
  const maxAge = queued ? (request.facts.danger ? 3000 : 5000) : (request.facts.danger ? 8000 : 45000);
  if (now - request.createdAt >= maxAge) return queued ? 'queue-expired' : 'snapshot-expired';
  return null;
}
