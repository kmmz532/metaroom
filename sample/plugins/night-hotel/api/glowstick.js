// Timed chemical light: automatic activation, with the same charge and fade in both games.
export const GLOW_SECONDS = 65;
export const GLOW_MAX_SECONDS = 120;
export const GLOW_COLOR = 0x76c996;
export const GLOW_RANGE = 2.4;
export const addGlowTime = seconds => Math.min(GLOW_MAX_SECONDS, seconds + GLOW_SECONDS);
export const glowIntensity = seconds => .65 * Math.min(1, Math.max(0, seconds) / 8);
