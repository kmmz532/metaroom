// A wooden sliding door: the runners rub along the sill, then the frame meets the post.
export function slideUrl(kind = 'slide') {
  const rate = 16000, length = Math.round(rate * .85), bytes = new Uint8Array(44 + length * 2);
  const view = new DataView(bytes.buffer);
  const tag = (offset, text) => { for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i); };
  tag(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true); tag(8, 'WAVE'); tag(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); tag(36, 'data'); view.setUint32(40, length * 2, true);
  let seed = 137, low = 0, lower = 0;
  for (let i = 0; i < length; i++) {
    const t = i / rate, stop = t - .62;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const white = seed / 2147483648 - 1;
    low += .38 * (white - low); lower += .07 * (white - lower);
    const rub = t < .62 ? Math.sin(Math.PI * Math.min(1, t / .62)) ** .6 * (.75 + .25 * Math.sin(2 * Math.PI * 27 * t)) : 0;
    const knock = stop < 0 ? 0 : Math.min(1, stop / .001) * (.42 * Math.sin(2 * Math.PI * 172 * stop) * Math.exp(-stop / .035) +
      .22 * Math.sin(2 * Math.PI * 415 * stop) * Math.exp(-stop / .018) + .3 * low * Math.exp(-stop / .012));
    const envelope = Math.sin(Math.PI * Math.min(1, t / .45)) ** 2 * Number(t < .45);
    const tap = (frequency, decay) => Math.sin(2 * Math.PI * frequency * t) * Math.exp(-t / decay) * Math.min(1, t / .003);
    const ceramic = (offset, f, decay) => {
      const age = t - offset;
      return age < 0 ? 0 : Math.min(1, age / .0015) * Math.exp(-age / decay) * (Math.sin(2 * Math.PI * f * age) * .35 + (white - low) * .65);
    };
    const sample = kind === 'smash' ? .8 * ceramic(0, 2100, .035) + .36 * ceramic(.045, 3400, .045) + .23 * ceramic(.13, 2700, .06) + .17 * ceramic(.26, 1750, .035) :
      kind === 'jar' ? .35 * tap(830, .09) + .18 * tap(1240, .05) + .15 * low * envelope :
      kind === 'basket' ? .55 * (white - low) * envelope * (.7 + .3 * Math.sin(t * 160)) :
      kind === 'stand' ? .3 * (white - lower) * envelope :
      kind === 'chest' ? .4 * tap(150, .045) + .2 * tap(330, .025) + .4 * (low - lower) * envelope :
      .55 * (low - lower) * rub + knock;
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true);
  }
  return 'data:audio/wav;base64,' + btoa(String.fromCharCode(...bytes));
}
