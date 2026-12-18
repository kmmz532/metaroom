// Compact, copyable debug view. The original trace remains available as JSON.
function preview(value, limit = 120) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > limit ? text.slice(0, limit) + '…' : text;
}

function observationSummary(messages) {
  try {
    const facts = JSON.parse(messages?.find(message => message.role === 'user')?.content ?? '{}');
    const p = facts.perception ?? {};
    return [
      p.room != null && 'room ' + p.room,
      p.danger && 'danger',
      p.solo && 'solo',
      p.stamina != null && 'stamina ' + p.stamina,
      p.keyFound != null && (p.keyFound ? 'key found' : 'key missing'),
      p.distanceToFriend != null && 'friend ' + p.distanceToFriend + 'm',
      p.shelters?.length && 'shelters ' + p.shelters.map(s => s.id + ':' + s.distance + 'm').join(', '),
      p.doors?.length && 'doors ' + p.doors.map(d => d.id + ':' + d.distance + 'm' + (d.visited ? ' visited' : '')).join(', '),
      facts.allowedActions?.length && 'choices ' + facts.allowedActions.join(', ')
    ].filter(Boolean).join(' · ');
  } catch {
    return '';
  }
}

export function summarizeDecisionHistory(history) {
  return history.map(entry => {
    const status = String(entry.status ?? 'pending').replace(/^(invalid \([^)]+\)):[\s\S]*$/, '$1');
    const time = Number.isFinite(entry.durationMs) ? ' · ' + (entry.durationMs / 1000).toFixed(1) + 's' : '';
    const model = entry.model?.split('/').at(-1);
    const header = '#' + entry.id + ' · ' + status + time + (model ? ' · ' + model : '') + (entry.mode ? ' · ' + entry.mode : '') + (entry.policy ? ' · ' + (entry.budget?.reasoning ? entry.policy : 'direct') : '');
    const observation = observationSummary(entry.messages);
    const attempts = (entry.attempts ?? []).map(attempt => {
      const parsed = attempt.interpretation;
      const selection = attempt.parsed ?? parsed?.action ?? parsed?.candidate ?? parsed?.candidates?.join(' / ') ?? '—';
      const reason = attempt.reason ?? attempt.error ?? parsed?.rejection;
      const attemptTime = Number.isFinite(attempt.durationMs) ? ' (' + (attempt.durationMs / 1000).toFixed(1) + 's)' : '';
      const distance = Number.isFinite(parsed?.shelterDistance) ? ' (' + parsed.shelterDistance + 'm / nearest ' + parsed.nearestShelterDistance + 'm)' : '';
      return '  ' + (attempt.retry ? 'retry' : 'raw') + attemptTime + ': ' + (preview(attempt.raw) || '(empty)') + '\n  → ' + selection + (parsed?.format ? ' [' + parsed.format + ']' : '') + (reason ? ' [' + preview(reason, 80) + ']' : '') + distance;
    });
    const events = (entry.executionEvents ?? []).map(event => event.status + (event.target != null ? ' (' + event.target + ')' : ''));
    return [header, observation && '  in: ' + observation, ...attempts, events.length && '  exec: ' + events.join(' → ')].filter(Boolean).join('\n');
  }).join('\n\n');
}
