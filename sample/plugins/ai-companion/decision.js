// Pure decision protocol shared by game adapters and evaluation.
export function allowedActions(facts) {
  return facts.danger
    ? (facts.shelters ?? []).map(d => 'hide-' + d.id)
    : ['search', 'follow', 'rest', ...(facts.doors ?? []).map(d => 'inspect-' + d.id.toLowerCase())];
}

export function decisionMessages(facts, mode = 'free') {
  const actions = allowedActions(facts);
  const identity = 'I am MetAI, a character inside the hotel. This is my own decision, not a player request. I act as a hotel companion, not an assistant answering a question. The next message is my observation snapshot. My previous selection is an intention, not proof of execution. Only recorded outcomes establish what happened. Do not restate the snapshot. ';
  const system = identity + (facts.danger
    ? 'Choose a nearby known shelter. Return one token from allowedActions.'
    : 'You are a hotel companion. Advance safely together. Continue useful work and avoid repeating failed actions. Stamina ranges from 0 (exhausted) to 100 (full). Distances are meters. Explored points count visited locations, not score. Empty doors means none observed. Follow when separated, rest when tired, search for missing keys. Never invent observations. Choose immediately from allowedActions. Do not explain or restate the input. Return only the selected action.');
  const { goal, previousDecision, recentResults, previousRoomResults, unreachablePoints, ...perception } = facts;
  const actionMeanings = Object.fromEntries(actions.map(action => [action, action === 'search' ? 'Explore reachable locations for the key or objective' : action === 'follow' ? 'Move toward my companion' : action === 'rest' ? 'Recover stamina' : action.startsWith('inspect-') ? 'Prioritize exploring the observed side door ' + action.slice(8).toUpperCase() : 'Move to known shelter ' + action.slice(5)]));
  return [
    { role: 'system', content: mode === 'choice' ? system + ' Output the number of the selected option (1-based), not its name.' : mode === 'json' ? system + ' Output exactly one JSON object with the key action and the selected action as its string value.' : system },
    { role: 'user', content: JSON.stringify({ goal: goal ?? 'stay safe', perception, memory: { previousDecision, recentResults, previousRoomResults, unreachablePoints }, allowedActions: actions, ...(mode === 'choice' && { choices: actions.map((action, i) => ({ number: i + 1, action })) }), actionMeanings }) }
  ];
}

export function parseDecision(raw, facts, mode = 'free') {
  if (mode === 'choice') {
    const number = String(raw ?? '').trim().match(/^(?:choice\s*:\s*)?(\d+)\.?$/i)?.[1];
    if (number) return allowedActions(facts)[Number(number) - 1] ?? null;
  }
  const action = String(raw ?? '').trim().toLowerCase().match(/^(?:\*\*|`)?(search|follow|rest|inspect-[a-f]|hide-\d+)(?:\*\*|`)?(?=$|[\s.!:])/)?.[1];
  const source = String(raw ?? '').trim().replace(/^\x60{3}(?:json|text)?[ \t]*\r?\n([\s\S]*?)\r?\n\x60{3}$/i, '$1').trim();
  const labeled = source.match(/^(?:\*\*)?(?:selected[\s_-]*action|final[\s_-]*action|action|decision)(?:\*\*)?\s*:\s*(?:\*\*)?["'\x60]?([a-z]+(?:-[a-z0-9]+)?)["'\x60]?(?:\*\*)?\s*\.?$/i)?.[1]?.toLowerCase();
  const standalone = source.match(/^(?:\*\*)?["'\x60]?([a-z]+(?:-[a-z0-9]+)?)["'\x60]?(?:\*\*)?\s*\.?$/i)?.[1]?.toLowerCase();
  let jsonAction;
  try {
    const value = JSON.parse(source);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const keys = Object.keys(value);
      if (keys.length === 1 && ['selectedAction', 'action'].includes(keys[0]) && typeof value[keys[0]] === 'string') jsonAction = value[keys[0]].toLowerCase();
    }
  } catch { /* Not a JSON action. */ }
  const selected = standalone ?? labeled ?? jsonAction ?? action;
  return allowedActions(facts).includes(selected) ? selected : null;
}
