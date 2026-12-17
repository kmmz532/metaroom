// Hotel sound direction: looping beds, the approaching threat, heartbeat and distant noises.
// Recordings are CC0 (see CREDITS.md). Playback and the volume setting belong to the audio plugin.
const DISTANT = ['creak-1', 'door', 'creak-2', 'knock', 'moan'];
const THREATENED = ['waiting', 'warning', 'passing', 'rebound', 'chase-intro', 'chase'];

// Target level of every loop for the current situation. Loops that are not listed fade out.
export function loopLevels({ phase, room, hidden = false, threat = null }) {
  if (phase === 'failed' || phase === 'complete') return {};
  if (phase === 'chase' || phase === 'chase-intro')
    return phase === 'chase' ? { chase: { gain: 0.75 }, 'heart-fast': { gain: 0.35 } } : { 'heart-fast': { gain: 0.6 } };
  const tense = THREATENED.includes(phase);
  const levels = {
    ambient: { gain: tense ? 0.2 : 0.5 },
    // The building itself grows louder on higher floors.
    deep: { gain: (tense ? 0.5 : 0.12) + 0.3 * Math.min(1, room / 50) }
  };
  if (phase === 'waiting') levels['heart-slow'] = { gain: 0.35 };
  else if (tense) levels['heart-fast'] = { gain: hidden ? 0.7 : 0.5 };
  if (phase === 'passing' && threat) levels[threat.kind] = { gain: threat.gain, pan: threat.pan };
  return levels;
}

export function createHotelSound(audio, random = Math.random) {
  const loops = new Map();
  let loaded = false;
  let distant = 12;
  // Recordings are fetched on the first visit rather than when the sample starts.
  function load() {
    if (loaded) return;
    loaded = true;
    const recordings = import.meta.glob('./assets/*.mp3', { eager: true, query: '?url', import: 'default' });
    for (const [path, url] of Object.entries(recordings))
      audio.addEffect(`night-hotel/${path.split('/').at(-1).replace(/\.mp3$/, '')}`, { url });
  }
  function stop() {
    for (const loop of loops.values()) loop.stop(0.6);
    loops.clear();
    distant = 12;
  }
  return {
    load,
    stop,
    play(name, gain = 0.55, spatial = { gain: 1, pan: 0 }) {
      load();
      audio.playSfx(`night-hotel/${name}`, { gain, spatial, share: false });
    },
    // Call every frame inside the hotel. onDistant(name) places an occasional far-off noise.
    update(dt, situation, onDistant) {
      load();
      const levels = loopLevels(situation);
      for (const [name, level] of Object.entries(levels)) {
        if (!loops.has(name)) loops.set(name, audio.playLoop(`night-hotel/loop-${name}`, { ...level, fade: 0.8 }));
        else loops.get(name).set(level);
      }
      for (const [name, loop] of loops) if (!levels[name]) { loop.stop(name === 'chase' ? 1.5 : 0.9); loops.delete(name); }
      if (situation.phase !== 'safe') return;
      distant -= dt;
      if (distant > 0) return;
      distant = 14 + random() * 22;
      // The voice is reserved for rooms after the introduction and the first floor.
      const names = situation.room > 10 ? DISTANT : DISTANT.slice(0, -1);
      onDistant?.(`distant-${names[Math.floor(random() * names.length)]}`);
    },
    dispose: stop
  };
}
