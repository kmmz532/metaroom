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
    ? 'Choose the known shelter with the smallest distance in meters. Smaller distance means closer. Select one allowed action.'
    : 'You are a hotel companion. Advance safely together. Continue useful work and avoid repeating failed actions. Stamina ranges from 0 (exhausted) to 100 (full). Distances are meters. Explored points count visited locations, not score. Empty doors means none observed. Follow when separated, rest when tired, search for missing keys. Never invent observations. Choose immediately from allowedActions.');
  const { goal, previousDecision, recentResults, previousRoomResults, unreachablePoints, ...perception } = facts;
  const actionMeanings = Object.fromEntries(actions.map(action => {
    if (action === 'search') return [action, 'Explore reachable locations for the key or objective'];
    if (action === 'follow') return [action, 'Move toward my companion'];
    if (action === 'rest') return [action, 'Recover stamina'];
    if (action.startsWith('inspect-')) return [action, 'Prioritize exploring the observed side door ' + action.slice(8).toUpperCase()];
    const shelter = facts.shelters?.find(d => `hide-${d.id}` === action);
    const distance = Number.isFinite(shelter?.distance) ? ` (${shelter.distance} m)` : '';
    return [action, 'Move to known shelter ' + action.slice(5) + distance];
  }));
  const format = mode === 'choice' ? 'Return only the number of the selected option (1-based), not its name.' : mode === 'json' ? 'Return only a JSON object with the key action and the selected action as its string value.' : 'Return only the selected action from allowedActions.';
  return [
    { role: 'system', content: `${system} ${format}` },
    { role: 'user', content: JSON.stringify({ goal: goal ?? 'stay safe', perception, memory: { previousDecision, recentResults, previousRoomResults, unreachablePoints }, allowedActions: actions, ...(mode === 'choice' && { choices: actions.map((action, i) => ({ number: i + 1, action })) }), actionMeanings }) }
  ];
}

// Interpret only an explicit selection, never a keyword somewhere in a thought.
export function interpretDecision(raw, facts, mode = 'free') {
  const allowed = allowedActions(facts);
  const source = String(raw ?? '').trim().replace(/^\x60{3}(?:json|text)?[ \t]*\r?\n([\s\S]*?)\r?\n\x60{3}$/i, '$1').trim();
  const result = (candidate, format) => {
    const action = allowed.includes(candidate) ? candidate : null;
    const outcome = { action, candidate, format, rejection: action ? null : candidate ? 'not-allowed' : 'action-format' };
    if (action && facts.danger) {
      const distances = (facts.shelters ?? []).map(s => s.distance).filter(Number.isFinite);
      const selected = (facts.shelters ?? []).find(s => 'hide-' + s.id === action)?.distance;
      if (distances.length && Number.isFinite(selected)) {
        outcome.shelterDistance = selected;
        outcome.nearestShelterDistance = Math.min(...distances);
      }
    }
    return outcome;
  };
  if (mode === 'choice') {
    const number = source.match(/^(?:choice\s*:\s*)?(\d+)\.?$/i)?.[1];
    if (number) {
      const parsed = result(allowed[Number(number) - 1] ?? null, 'number');
      return { ...parsed, choiceNumber: Number(number), rejection: parsed.action ? null : 'not-allowed' };
    }
  }
  const labeled = source.match(/^(?:\*\*)?(?:selected[\s_-]*action|final[\s_-]*action|action|decision)(?:\*\*)?\s*:\s*(?:\*\*)?["'\x60]?([a-z]+(?:-[a-z0-9]+)?)["'\x60]?(?:\*\*)?\s*\.?$/i)?.[1]?.toLowerCase();
  const standalone = source.match(/^(?:\*\*)?["'\x60]?([a-z]+(?:-[a-z0-9]+)?)["'\x60]?(?:\*\*)?\s*\.?$/i)?.[1]?.toLowerCase();
  if (labeled) return result(labeled, 'label');
  if (standalone) return result(standalone, 'token');
  try {
    const value = JSON.parse(source);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const keys = Object.keys(value);
      if (keys.length === 1 && ['selectedAction', 'action'].includes(keys[0]) && typeof value[keys[0]] === 'string') return result(value[keys[0]].toLowerCase(), 'json');
    }
  } catch { /* Not a JSON action. */ }

  // A bounded grammar for direct commitments, including output from small models.
  const shelter = source.match(/^I (?:will |choose to |am going to )(?:move to|go to|hide in) (?:known )?shelter (\d+)\.?$/i)?.[1]
    ?? source.match(/^I choose (?:known )?shelter (\d+)\.?$/i)?.[1];
  if (shelter) return result('hide-' + shelter, 'intent');
  const intent = source.match(/^I (?:will |choose to |am going to )(search(?: for (?:the |a )?key)?|follow(?: (?:my|the) companion)?|rest)\.?$/i)?.[1]?.toLowerCase();
  if (intent) return result(intent.split(' ')[0], 'intent');
  // Preserve an explicit token followed by a reason, not alternatives or arbitrary prose.
  const explanation = source.match(/^(?:\*\*|\x60)?(search|follow|rest|inspect-[a-z0-9]+|hide-\d+)(?:\*\*|\x60)?\s*\.?\s+because\s+([^\r\n]+)$/i);
  if (explanation && !/\b(?:or|instead|rather|not|but)\b/i.test(explanation[2])) {
    const chosen = explanation[1].toLowerCase();
    const otherActions = explanation[2].toLowerCase().match(/\b(?:search|follow|rest|inspect-[a-z0-9]+|hide-\d+)\b/g) ?? [];
    if (otherActions.every(action => action === chosen)) return result(chosen, 'token-reason');
  }
  return result(null, null);
}

export function parseDecision(raw, facts, mode = 'free') {
  return interpretDecision(raw, facts, mode).action;
}
