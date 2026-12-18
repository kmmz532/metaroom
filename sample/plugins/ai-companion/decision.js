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

// Extract distinct action references. Match complete words/tokens, not substrings.
function mentionedActions(source) {
  const candidates = new Set();
  const text = source.toLowerCase();
  for (const match of text.matchAll(/(?<![\w-])(?:search|survey|follow|rest|inspect-[a-z0-9]+|hide-\d+)(?![\w-])/g)) {
    candidates.add(match[0] === 'survey' ? 'search' : match[0]);
  }
  const doors = [...text.matchAll(/\b(?:check|inspect|explore|investigate)\s+(?:the\s+)?(?:side\s+)?door\s+([a-z])\b/g)];
  for (const [, id] of doors) candidates.add('inspect-' + id);
  // A bare shelter number is an observation, not a choice. Require a movement/selection phrase.
  const shelterIntent = /\b(?:(?:move|moving|go|going|head|heading)\s+to|(?:hide|hiding)\s+in|choose|choosing|select|selecting)\s+(?:the\s+)?(?:known\s+)?shelter\s+\d+\b/.test(text);
  if (shelterIntent || [...candidates].some(action => action.startsWith('hide-'))) {
    for (const [, id] of text.matchAll(/\bshelter\s+(\d+)\b/g)) candidates.add('hide-' + id);
    for (const [, id] of text.matchAll(/\b(?:shelter\s+\d+|hide-\d+)\s*(?:[,/]|\bor\b|\band\b)\s*(\d+)\b/g)) candidates.add('hide-' + id);
  }
  if (doors.length || [...candidates].some(action => action.startsWith('inspect-'))) {
    for (const [, id] of text.matchAll(/\b(?:door\s+[a-z]|inspect-[a-z])\s*(?:[,/]|\bor\b|\band\b)\s*(?:door\s+)?([a-z])\b/g)) candidates.add('inspect-' + id);
  }
  return [...candidates];
}

// Exact answers are preferred. For prose, accept a single distinct unambiguous action reference.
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
  if (labeled) return result(labeled === 'survey' ? 'search' : labeled, labeled === 'survey' ? 'alias' : 'label');
  if (standalone) return result(standalone === 'survey' ? 'search' : standalone, standalone === 'survey' ? 'alias' : 'token');
  try {
    const value = JSON.parse(source);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const keys = Object.keys(value);
      if (keys.length === 1 && ['selectedAction', 'action'].includes(keys[0]) && typeof value[keys[0]] === 'string') return result(value[keys[0]].toLowerCase(), 'json');
    }
  } catch { /* Not a JSON action. */ }
  // Never salvage a malformed/multi-action structured reply as a prose keyword.
  if (/^[{\[]/.test(source)) return result(null, null);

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
    const otherActions = mentionedActions(source);
    if (otherActions.every(action => action === chosen)) return result(chosen, 'token-reason');
  }
  const candidates = mentionedActions(source);
  if (candidates.length > 1) return { ...result(null, 'mention'), candidates, rejection: 'ambiguous-action' };
  if (candidates.length === 1) {
    if (/\b(?:not|never|cannot|can['’]t|won['’]t|don['’]t|didn['’]t|isn['’]t|wasn['’]t|shouldn['’]t|wouldn['’]t|couldn['’]t|might|maybe|perhaps|possibly|unsure|rather|instead)\b/i.test(source) || /(?:\?|\b(?:or|and|then)\s*\.?)[\s]*$/i.test(source)) {
      return { ...result(null, 'mention'), candidates, rejection: 'uncertain-action' };
    }
    return result(candidates[0], 'mention');
  }
  return result(null, null);
}

export function parseDecision(raw, facts, mode = 'free') {
  return interpretDecision(raw, facts, mode).action;
}
