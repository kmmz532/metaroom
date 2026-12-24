import { chaseFootfall } from '../../../rooms/night-hotel/chase-layout.js';
// Hotel sound direction: quiet ambience that comes and goes, occasional noises, the approaching threat, heartbeat and chase music.
// Recordings are CC0 (see rooms/night-hotel/CREDITS.md). Playback and the volume setting belong to the audio plugin.
import { CHASE_END, CHASE_START, ROOM_COUNT } from '../../../rooms/night-hotel/room-plan.js';

const DISTANT = ['creak-1', 'door', 'creak-2'];
export const ambientSoundName = (random = Math.random) => 'distant-' + DISTANT[Math.min(DISTANT.length - 1, Math.floor(random() * DISTANT.length))];
const THREATENED = ['waiting', 'warning', 'passing', 'rebound', 'chase-intro', 'chase'];

const bedFor = (room) => room === ROOM_COUNT ? 'last-circuit' : room > CHASE_END ? 'still-corridor' : room > 15 ? 'deep' : 'ambient';
// Long recordings are decoded only when they are about to be used, to save memory on phones.
const MUSIC = ['reception-groove', 'ambient', 'deep', 'chase', 'narrow-passage', 'still-corridor', 'last-circuit'];
const SWELL_SECONDS = 22;

// Target level of every loop for the current situation. Loops that are not listed fade out.
export function loopLevels({ phase, room, hidden = false, threat = null, swell = false, reception = 'reception-groove' }) {
  if (phase === 'failed' || phase === 'complete') return {};
  if (room === 1 && phase === 'safe') return { [reception]: { gain: 0.5 } };
  if (phase === 'chase-intro') return { 'heart-fast': { gain: 0.6 } };
  if (phase === 'chase') {
    return { 'narrow-passage': { gain: 0.48 }, 'heart-fast': { gain: 0.35 } };
  }
  const tense = THREATENED.includes(phase);
  const levels = {};
  // Ambience drifts in and out instead of playing all the time.
  if (swell && !tense) levels[bedFor(room)] = { gain: 0.3 };
  if (phase === 'waiting') levels['heart-slow'] = { gain: 0.3 };
  else if (tense) levels['heart-fast'] = { gain: hidden ? 0.7 : 0.5 };
  if (phase === 'passing' && threat) levels[threat.kind] = { gain: threat.gain, pan: threat.pan };
  return levels;
}

// Short, dry wooden impact: low panel resonance plus a brief contact transient.
export function doorImpactUrl() {
  const rate = 24000, length = Math.round(rate * .24);
  const bytes = new Uint8Array(44 + length * 2);
  const view = new DataView(bytes.buffer);
  const tag = (offset, value) => { for (let i = 0; i < value.length; i++) bytes[offset + i] = value.charCodeAt(i); };
  tag(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true);
  tag(8, 'WAVE'); tag(12, 'fmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  tag(36, 'data'); view.setUint32(40, length * 2, true);
  let noise = 0, seed = 137;
  for (let i = 0; i < length; i++) {
    const t = i / rate;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const white = seed / 2147483648 - 1;
    noise += .24 * (white - noise);
    const mode = (hz, decay) => Math.sin(2 * Math.PI * hz * t) * Math.exp(-t / decay);
    const sample = Math.min(1, t / .001) * (.48 * mode(105, .038) + .23 * mode(187, .029) + .13 * mode(345, .018) + .08 * mode(620, .011) + .5 * noise * Math.exp(-t / .009));
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true);
  }
  return 'data:audio/wav;base64,' + btoa(String.fromCharCode(...bytes));
}

// Original, dedicated danger cues. A listening threat has a sustained rising
// metallic breath; a returning threat is announced by two separate low pulses.
export function warningCueUrl(kind) {
  const rate = 16000, duration = kind === 'echo' ? 1.3 : 1.05, length = Math.round(rate * duration);
  const bytes = new Uint8Array(44 + length * 2), view = new DataView(bytes.buffer);
  const tag = (offset, value) => { for (let i = 0; i < value.length; i++) bytes[offset + i] = value.charCodeAt(i); };
  tag(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true); tag(8, 'WAVE'); tag(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); tag(36, 'data'); view.setUint32(40, length * 2, true);
  let noise = 0, seed = 137;
  for (let i = 0; i < length; i++) {
    const t = i / rate;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    noise += .32 * (seed / 2147483648 - 1 - noise);
    let sample;
    if (kind === 'echo') {
      sample = [0, .47].reduce((sum, begin) => {
        const x = t - begin;
        return sum + (x < 0 ? 0 : Math.min(1, x / .018) * Math.exp(-x / .11) *
          (.43 * Math.sin(2 * Math.PI * 86 * x) + .26 * Math.sin(2 * Math.PI * 139 * x) + .12 * noise));
      }, 0);
    } else {
      const env = Math.sin(Math.PI * t / duration) ** 2;
      sample = env * (.29 * Math.sin(2 * Math.PI * (235 * t + 73 * t * t)) +
        .13 * Math.sin(2 * Math.PI * (381 * t + 44 * t * t)) + .22 * noise);
    }
    view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true);
  }
  return 'data:audio/wav;base64,' + btoa(String.fromCharCode(...bytes));
}

// reception names the loop of room 001; recordings ({ name: url }) adds a stage's own files.
const SOUND_HEIGHT = 1;
export function createHotelSound(audio, { random = Math.random, reception = 'reception-groove', recordings: own = {} } = {}) {
  const music = [...MUSIC, reception];
  const loops = new Map();
  let loaded = false;
  let distant = 15;
  let lastChaseStep=null;
  let swell = 8; // Seconds until the next swell; negative while one is playing.
  const recordings = new Map();
  // Recordings are fetched on the first visit rather than when the sample starts.
  function load() {
    if (loaded) return;
    loaded = true;
    audio.addEffect('night-hotel/door-impact', { url: doorImpactUrl() });
    audio.addEffect('night-hotel/warning-listener', { url: warningCueUrl('listener') });
    audio.addEffect('night-hotel/warning-echo', { url: warningCueUrl('echo') });
    const files = import.meta.glob('../assets/*.mp3', { eager: true, query: '?url', import: 'default' });
    for (const [path, url] of Object.entries(files)) recordings.set(path.split('/').at(-1).replace(/\.mp3$/, ''), url);
    for (const [name, url] of Object.entries(own)) recordings.set(name, url);
    for (const name of recordings.keys()) if (!music.includes(name.replace(/^loop-/, ''))) prepare(name);
  }
  function prepare(name) {
    if (!recordings.has(name)) return;
    audio.addEffect(`night-hotel/${name}`, { url: recordings.get(name) });
    recordings.delete(name);
  }
  function stop() {
    for (const loop of loops.values()) loop.stop(0.6);
    loops.clear();
    lastChaseStep=null;
    distant = 15;
    swell = 8;
  }
  return {
    load,
    stop,
    // With at, the other members also hear the recording from that position. Targets on the floor plan have no y.
    play(name, gain = 0.55, spatial = { gain: 1, pan: 0 }, at = null) {
      load();
      audio.playSfx(`night-hotel/${name}`, { gain, spatial, at: at && { x: at.x, y: at.y ?? SOUND_HEIGHT, z: at.z }, share: Boolean(at) });
    },
    // Call every frame inside the hotel. onDistant(name) places an occasional far-off noise.
    update(dt, situation, onDistant) {
      load();
      if (situation.phase === 'safe') {
        swell -= dt;
        if (swell < -SWELL_SECONDS) swell = 25 + random() * 25;
      } else swell = Math.max(swell, 12);
      if (situation.room >= CHASE_START - 1 && situation.room <= CHASE_END) prepare('loop-narrow-passage');
      if(situation.phase==='chase'&&Number.isFinite(situation.chaseTime)){
        const step=chaseFootfall(lastChaseStep,situation.chaseTime);lastChaseStep=step.count;
        if(step.side!==null&&situation.chaser){const {gain,pan}=situation.chaser;audio.playFootstep(1,step.side,{gain:gain*.85,pan});audio.caption?.('night-hotel/chaser-step',{gain,pan});}
      }else lastChaseStep=null;
      const levels = loopLevels({ ...situation, swell: swell < 0, reception });
      for (const [name, level] of Object.entries(levels)) {
        if (!loops.has(name)) {
          prepare(`loop-${name}`);
          loops.set(name, audio.playLoop(`night-hotel/loop-${name}`, { ...level, fade: name === bedFor(situation.room) ? 5 : 0.8 }));
        }
        else loops.get(name).set(level);
      }
      for (const [name, loop] of loops) if (!levels[name]) {
        loop.stop(name === reception ? 1.2 : name === 'chase' || name === 'narrow-passage' ? 1.5 : music.includes(name) ? 5 : 0.9);
        loops.delete(name);
      }
      if (situation.phase !== 'safe') return;
      distant -= dt;
      if (distant > 0) return;
      distant = 18 + random() * 22;
      onDistant?.(ambientSoundName(random));
    },
    dispose: stop
  };
}

// Local room ambience is not a warning. Choose from physical sound anchors
// on the connected chain; distant noises never imply an unconnected door.
export function ambientAnchor(rooms,current,random=Math.random){
 const adjacent=rooms.filter(r=>Math.abs(r.number-current.number)===1);
 const choices=adjacent.length?adjacent:[current];
 const room=choices[Math.min(choices.length-1,Math.max(0,Math.floor(random()*choices.length)))];
 return room.number<current.number?room.exit:room.entrance;
}
export function ambientLight(layout,tint){
 const base=({reception:7.5,ballroom:7.8,library:6.0,storage:5.9,bedroom:6.5,gallery:6.9,turn:6.6,maze:6.3,corridor:7.1,chase:6.8,finale:6.8})[layout]??6.8;
 return base*(1+(tint-1)*.025);
}

// Distinct readable warning patterns; reduced motion replaces modulation with a steady level.
export function threatWarningLight(kind, time, reduced=false){
 if(kind==='hush')return .56;
 if(reduced)return kind==='echo'?.48:.60;
 if(kind==='echo'){
  const phase=((time%2)+2)%2;
  const pulse=center=>Math.max(0,1-Math.abs(phase-center)/.25);
  return .82-.55*Math.max(pulse(.35),pulse(.95));
 }
 return .58+.30*Math.sin(time*5);
}
export function threatWarningSound(kind){
 return kind === 'hush' || kind === 'listener' ? 'warning-listener' : kind === 'echo' ? 'warning-echo' : 'warning';
}
