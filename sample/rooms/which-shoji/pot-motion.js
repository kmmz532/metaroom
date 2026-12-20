// A shared trajectory for the actual pot and the avatar's grasp. The pot
// remains on the furniture until contact, then follows the hand until release.
export const potClamp = t => Math.max(0, Math.min(1, t));
export const potEase = t => { const v = potClamp(t); return v * v * (3 - 2 * v); };
const mix = (a, b, t) => a + (b - a) * t;
export const POT_CONTACT = .32;
export const POT_RELEASE = 1.05;
export const POT_IMPACT = 1.55;
export const POT_READY = 1.8;

export function potMotionFrame(start, impact, seconds, impactHeight = .09) {
  const carry = potEase((seconds - POT_CONTACT) / (POT_RELEASE - POT_CONTACT));
  const release = [mix(start[0], impact[0], .48), Math.max(1.12, start[1] + .32), mix(start[2], impact[2], .48)];
  const flight = potClamp((seconds - POT_RELEASE) / (POT_IMPACT - POT_RELEASE));
  const position = seconds < POT_RELEASE
    ? [mix(start[0], release[0], carry), mix(start[1], release[1], carry), mix(start[2], release[2], carry)]
    : [mix(release[0], impact[0], flight), mix(release[1], impactHeight, flight * flight) + .15 * Math.sin(Math.PI * flight), mix(release[2], impact[2], flight)];
  return { position, tilt: -.12 * carry + flight * 2.6, shattered: seconds >= POT_IMPACT, ready: seconds >= POT_READY };
}
