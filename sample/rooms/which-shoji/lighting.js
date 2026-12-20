import { threatWarningLight } from '../../plugins/night-hotel/api/sound.js';
import { presencePlace } from './layout.js';

// Use the hotel's low fill and near-extinguished passing lights. Dim the
// adjoining room too: non-shadow-casting pool lights otherwise leak through
// paper walls and make a supposedly unlit room bright.
export function shojiLighting(run, room, reduced = false) {
  const encounter = run?.encounter;
  const first = encounter?.from ?? encounter?.room;
  const last = encounter?.room;
  const threatened = encounter && room >= first && room <= last;
  const nearby = encounter && room >= first - 1 && room <= last + 1;
  let scale = 1, ambient = room === 0 ? .32 : .22;
  if (run?.isBlackout?.(room)) { scale = .08; ambient = .045; }
  else if (run?.isDimmed?.(room)) { scale = .28; ambient = .085; }
  if (nearby) {
    let danger = 1;
    if (encounter.phase === 'passing') danger = .07;
    else if (encounter.phase === 'gap') danger = .20;
    else if (encounter.phase === 'warning') danger = .70 * threatWarningLight(encounter.kind === 'listener' ? 'hush' : encounter.kind, encounter.time, reduced);
    else if (encounter.phase === 'chase') danger = reduced ? .50 : .48 + .10 * Math.sin(encounter.time * 4);
    if (danger < 1) {
      const factor = threatened ? danger : Math.max(.18, danger);
      scale = Math.min(scale, factor);
      ambient = Math.min(ambient, .025 + .16 * factor);
    }
  }
  return { scale, ambient };
}

// A passing presence disturbs objects as it travels, not every room at once.
export function shojiVibration(encounter, room, reduced = false) {
  if (!encounter || reduced) return 0;
  if (encounter.phase === 'passing') {
    const place = presencePlace(encounter);
    return Math.max(0, 1 - Math.abs(place.room + place.fraction - room - .5) / 1.25);
  }
  if (Math.abs(encounter.room - room) > 1) return 0;
  if (encounter.phase === 'warning') return encounter.room === room ? .25 : .10;
  if (encounter.phase === 'gap') return .16;
  if (encounter.phase === 'chase') return encounter.room === room ? .65 : .15;
  return 0;
}
