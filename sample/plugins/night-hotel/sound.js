// Small original PCM sounds. No downloads, remote assets or separate volume controls.
const RATE = 22050;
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
// Original 144 BPM eight-bar loop, generated locally. No borrowed melody or sample.
function chaseMusic(t,n){
  const beat=144/60, b=t*beat, q=Math.floor(b*2), f=b*2-q;
  const notes=[45,45,48,43,45,51,48,43,41,41,44,48,41,46,44,39,43,43,46,50,43,48,46,38,45,45,48,51,43,46,40,43];
  const hz=440*2**((notes[q%notes.length]-69)/12);
  const pulse=(sine(hz,t)+.45*sine(hz*2,t)+.23*sine(hz*3,t))*Math.exp(-3.8*f)*.23;
  const kick=sine(55+42*Math.exp(-17*(b%1)),t)*Math.exp(-14*(b%1))*.40;
  const snare=(q%4===2?n*.55:0)*Math.exp(-10*f);
  const hat=n*.16*Math.exp(-13*f);
  const root=440*2**((notes[Math.floor(q/8)*8%notes.length]-81)/12);
  return pulse+kick+snare+hat+.12*sine(root,t)+.07*sine(root*1.5,t);
}
export function createHotelSound(audio) {
  const sounds = {
    'drawer-open': wav(0.65, (t, n) => n * 0.6 * Math.sin(Math.PI * t / 0.65) +
      sine(155 + t * 80, t) * 0.10 * Math.exp(-3 * t) + sine(82, t) * 0.28 * Math.exp(-60 * Math.abs(t - 0.53))),
    'drawer-close': wav(0.42, (t, n) => n * 0.32 * Math.sin(Math.PI * t / 0.42) +
      (sine(115, t) * 0.46 + n * 0.5) * Math.exp(-55 * Math.abs(t - 0.31))),
    'desk-rattle': wav(0.68, (t, n) => [0.04, 0.17, 0.31, 0.49].reduce((sum, start) => {
      const d = t - start;
      return d < 0 ? sum : sum + (sine(74, d) * 0.5 + n * 0.42) * Math.exp(-30 * d) * 0.52;
    }, 0)),
    'shelf-rattle': wav(0.8, (t, n) => {
      const knocks = [0.03, 0.13, 0.20, 0.33, 0.47, 0.56, 0.69];
      return knocks.reduce((sum, start, j) => {
        const d = t - start;
        if (d < 0) return sum;
        return sum + (sine(115 + j * 19, d) * 0.42 + sine(320 + j * 13, d) * 0.13 + n * 0.65) * Math.exp(-38 * d) * 0.47;
      }, 0);
    }),
    key: wav(0.75, (t) => [0.02, 0.14, 0.28].reduce((a, start, i) => {
      const d = t - start;
      return a + (d < 0 ? 0 : (sine(1400 + i * 120, d) + sine(2273 + i * 90, d) * 0.35) * Math.exp(-15 * d) * 0.22);
    }, 0)),
    'chest-open': wav(.72,(t,n)=> (n*.45+sine(132+t*45,t)*.15)*Math.sin(Math.PI*t/.72)+sine(260,t)*.25*Math.exp(-45*Math.abs(t-.12))),
    'closet-pressure': wav(1.6,(t,n,d)=>(n*.38+sine(56,t)*.24+sine(109,t)*.12)*Math.sin(Math.PI*t/d)*(.35+.65*Math.pow(Math.sin(t*11),2))),
    presence: wav(3.4, (t, n, d) => (sine(47, t) * 0.17 + sine(92, t) * 0.08 + n * 0.21) * Math.sin(Math.PI * t / d) * (0.65 + 0.35 * Math.sin(t * 4))),
    warning: wav(2.6, (t, n) => (sine(310, t) * 0.08 + n * 0.35) * (0.5 + 0.5 * sine(7, t)) *
      Math.sin(Math.PI * t / 2.6) + sine(62, t) * 0.22 * Math.exp(-30 * Math.abs(t - 0.16))),
    rush: wav(3.6, (t, n, d) => (n * 1.4 + sine(39 + 65 * Math.sin(Math.PI * t / d), t) * 0.30 +
      sine(73, t) * 0.16) * Math.pow(Math.sin(Math.PI * t / d), 1.6)),
    hush: wav(5.2,(t,n,d)=>(sine(44,t)*.32+sine(151,t)*.07+n*.32)*Math.sin(Math.PI*t/d)*(.4+.6*Math.pow(Math.sin(t*7),2))),
    echo: wav(3.6, (t, n, d) => (sine(280 + Math.sin(t * 5) * 70, t) * 0.27 +
      sine(419 + t * 50, t) * 0.16 + n * 0.28) * (0.55 + 0.45 * sine(9, t)) * Math.sin(Math.PI * t / d)),
    ambient: wav(7, (t, n, d) => (sine(54, t) * 0.09 + sine(81.2, t) * 0.045 + n * 0.10 +
      sine(174, t) * 0.025 * (0.5 + 0.5 * sine(0.31, t))) * Math.sin(Math.PI * t / d)),
    fail: wav(1.25, (t, n) => (n * 0.8 + sine(180 - 90 * t, t) * 0.35 +
      sine(422 - 180 * t, t) * 0.17) * Math.exp(-3.2 * t))
  };
  for (const [name, url] of Object.entries(sounds)) audio.addEffect(`night-hotel/${name}`, { url });
  const recordings = import.meta.glob('./assets/*.mp3', { eager: true, query: '?url', import: 'default' });
  for (const [path, url] of Object.entries(recordings)) {
    const name = path.split('/').at(-1).replace(/\.mp3$/, '');
    audio.addEffect(`night-hotel/${name}`, { url });
  }
  const chaseUrl=wav(32*60/144,chaseMusic);
  const music=new Audio(chaseUrl);music.loop=true;music.preload='auto';
  let chasing=false;
  const syncVolume=()=>{music.volume=Math.min(1,Math.max(0,(audio.volume?.()??.7)*.55));};
  // Retry only on genuine input if autoplay was blocked.
  const resume=()=>{if(chasing&&music.paused){syncVolume();music.play().catch(()=>{});}};
  addEventListener('pointerdown',resume,true);addEventListener('keydown',resume,true);
  return {
    chase(on){chasing=on;if(!on){music.pause();music.currentTime=0;return;}syncVolume();music.play().catch(()=>{});},
    updateChase(){if(chasing)syncVolume();},
    play(name, gain = 0.55, spatial = { gain: 1, pan: 0 }) {
      const recording = name === 'win' ? 'success' : name;
      audio.playSfx(`night-hotel/${recording}`, { gain, spatial, share: false });
      if (name === 'drawer-close') audio.playSfx('night-hotel/wood-thump', { gain: gain * 0.45, delay: 0.23, spatial, share: false });
    },
    dispose: () => {chasing=false;removeEventListener('pointerdown',resume,true);removeEventListener('keydown',resume,true);music.pause();music.removeAttribute('src');URL.revokeObjectURL(chaseUrl);Object.values(sounds).forEach((url) => URL.revokeObjectURL(url));}
  };
}
