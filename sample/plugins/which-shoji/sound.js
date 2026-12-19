// Lightweight original cues, using the shared audio plugin's volume settings.
function cueUrl(kind) {
  const rate = 16000, length = Math.round(rate * .65), bytes = new Uint8Array(44 + length * 2);
  const view = new DataView(bytes.buffer);
  const tag = (offset, text) => { for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i); };
  tag(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true); tag(8, 'WAVE'); tag(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); tag(36, 'data'); view.setUint32(40, length * 2, true);
  const tone = (t, at, frequency, decay) => {
    const age = t - at;
    return age < 0 ? 0 : Math.sin(2 * Math.PI * frequency * age) * Math.min(1, age / .008) * Math.exp(-age / decay);
  };
  for (let i = 0; i < length; i++) {
    const t = i / rate;
    let sample;
    if (kind === 'key') sample = .35 * tone(t, 0, 580, .12) + .22 * tone(t, .10, 880, .12);
    else if (kind === 'empty') sample = .45 * tone(t, 0, 140, .035) + .18 * tone(t, .02, 270, .035);
    else if (kind === 'listener') sample = .42 * tone(t, 0, 85, .18) + .15 * tone(t, .16, 112, .20);
    else if (kind === 'failure') sample = .45 * tone(t, 0, 58, .25) + .25 * tone(t, 0, 97, .18);
    else sample = .48 * tone(t, 0, 117, .06) + .34 * tone(t, .28, 96, .08);
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true);
  }
  return 'data:audio/wav;base64,' + btoa(String.fromCharCode(...bytes));
}
export function createShojiSound(audio) {
  const loaded = new Set();
  return (kind, gain = .55) => {
    if (!loaded.has(kind)) {
      audio.addEffect('which-shoji/' + kind, { url: cueUrl(kind) });
      loaded.add(kind);
    }
    audio.playSfx('which-shoji/' + kind, { gain });
  };
}
