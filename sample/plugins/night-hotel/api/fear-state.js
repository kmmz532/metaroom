// Shared, dependency-free horror phases and multiplayer action fields.
const LEVELS = Object.freeze({ waiting: .35, warning: .75, rebound: .75, passing: 1, 'chase-intro': 1, chase: 1, failed: 1 });
export const fearLevel = phase => LEVELS[phase] ?? 0;
export const anxiousGaze = level => level > 0 ? Math.min(1, .45 + level * .75) : 0;

// Keep the established wire fields for all stages and companions.
export function fearAction(level, time) {
  return { hotelFear: level, hotelGaze: anxiousGaze(level),
    ...(Number.isFinite(time) && { hotelGazeTime: level > 0 ? Math.round(time * 1000) / 1000 : 0 }) };
}
