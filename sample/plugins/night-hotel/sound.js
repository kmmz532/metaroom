// Small original PCM sounds. No downloads, remote assets or separate volume controls.
const RATE = 11025;
function wav(seconds, sample) {
  const count = Math.floor(RATE * seconds);
  const bytes = new Uint8Array(44 + count * 2);
  const view = new DataView(bytes.buffer);
  const str = (offset, s) => [...s].forEach((c, i) => { bytes[offset + i] = c.charCodeAt(0); });
  str(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true);
  str(8, 'WAVE'); str(12, 'fmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true); view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  str(36, 'data'); view.setUint32(40, count * 2, true);
  let noise = 0;
  let rng = 13;
  for (let i = 0; i < count; i++) {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    noise += (rng / 0x80000000 - 1 - noise) * 0.16;
    const t = i / RATE;
    const value = sample(t, noise, seconds) * Math.min(1, t * 35, (seconds - t) * 35);
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, value)) * 32767), true);
  }
  return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
}
const sine = (hz, t) => Math.sin(2 * Math.PI * hz * t);
export function createHotelSound(audio) {
  const sounds = {
    door: wav(1.05, (t, n) => (sine(89 + 12 * Math.sin(t * 6), t) * 0.18 + n * 0.6) * Math.sin(Math.PI * t) + sine(55, t) * 0.45 * Math.exp(-35 * Math.abs(t - 0.88))),
    drawer: wav(0.45, (t, n) => n * 0.7 * Math.sin(Math.PI * t / 0.45) + sine(80, t) * 0.25 * Math.exp(-18 * t)),
    key: wav(0.55, (t) => (sine(830, t) + sine(1371, t) * 0.6) * Math.exp(-9 * t) * 0.25),
    warning: wav(2, (t, n) => (sine(43, t) * 0.35 + sine(58, t) * 0.18 + n * 0.12) * (0.5 + 0.5 * sine(1.4, t))),
    rush: wav(2.6, (t, n, d) => (n * 0.65 + sine(47, t) * 0.33 + sine(74, t) * 0.15) * Math.sin(Math.PI * t / d)),
    echo: wav(2.6, (t, n, d) => (n * 0.35 + sine(130 - t * 15, t) * 0.28 + sine(191, t) * 0.15) * Math.sin(Math.PI * t / d)),
    ambient: wav(7, (t, n, d) => (sine(35, t) * 0.17 + sine(48, t) * 0.07 + n * 0.15) * Math.sin(Math.PI * t / d)),
    fail: wav(0.95, (t, n) => (n * 0.55 + sine(61, t) * 0.5) * Math.exp(-3 * t)),
    win: wav(1.3, (t) => (sine(262, t) + sine(330, t) + sine(392, t)) * 0.11 * Math.exp(-2 * t))
  };
  for (const [name, url] of Object.entries(sounds)) audio.addEffect(`night-hotel/${name}`, { url });
  return {
    play: (name, gain = 0.55) => audio.playSfx(`night-hotel/${name}`, { gain, share: false }),
    dispose: () => Object.values(sounds).forEach((url) => URL.revokeObjectURL(url))
  };
}
