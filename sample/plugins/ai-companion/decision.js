// Pure decision protocol shared by game adapters and evaluation.
export function allowedActions(facts) {
  return facts.danger
    ? (facts.shelters ?? []).map(d => 'hide-' + d.id)
    : ['search', 'follow', 'rest', ...(facts.doors ?? []).map(d => 'inspect-' + d.id.toLowerCase())];
}

export function decisionMessages(facts) {
  const actions = allowedActions(facts);
  const identity = 'I am MetAI, a character inside the hotel. This is my own decision, not a player request. I act as a hotel companion, not an assistant answering a question. The next message is my observation snapshot. My previous selection is an intention, not proof of execution. Only recorded outcomes establish what happened. Do not restate the snapshot. ';
  const system = identity + (facts.danger
    ? 'Choose a nearby known shelter. Return one token from allowedActions.'
    : 'You are a hotel companion. Advance safely together. Continue useful work and avoid repeating failed actions. Stamina ranges from 0 (exhausted) to 100 (full). Distances are meters. Explored points count visited locations, not score. Empty doors means none observed. Follow when separated, rest when tired, search for missing keys. Never invent observations. Choose immediately from allowedActions. Do not explain or restate the input. Return only the selected action.');
  const { goal, previousDecision, recentResults, previousRoomResults, unreachablePoints, ...perception } = facts;
  const actionMeanings = Object.fromEntries(actions.map(action => [action, action === 'search' ? 'Explore reachable locations for the key or objective' : action === 'follow' ? 'Move toward my companion' : action === 'rest' ? 'Recover stamina' : action.startsWith('inspect-') ? 'Prioritize exploring the observed side door ' + action.slice(8).toUpperCase() : 'Move to known shelter ' + action.slice(5)]));
  return [
    { role: 'system', content: system },
    { role: 'user', content: JSON.stringify({ goal: goal ?? 'stay safe', perception, memory: { previousDecision, recentResults, previousRoomResults, unreachablePoints }, allowedActions: actions, actionMeanings }) }
  ];
}

export function parseDecision(raw, facts) {
  const action = String(raw ?? '').trim().toLowerCase().match(/^(?:\*\*|`)?(search|follow|rest|inspect-[a-f]|hide-\d+)(?:\*\*|`)?(?=$|[\s.!:])/)?.[1];
  return allowedActions(facts).includes(action) ? action : null;
}
