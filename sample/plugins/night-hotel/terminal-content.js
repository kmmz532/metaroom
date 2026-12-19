import { modeTable } from './api/views.js';
import { DIFFICULTIES, rulesFor } from './game.js';
import { doorNumber } from '../../rooms/night-hotel/room-plan.js';

// Read from the game's own rules, so that the text cannot drift from them.
export function difficultyTable(current, t, onSelect = null) {
  const rows = {
    warning: (mode) => t('hotel.difficulty.seconds', { count: rulesFor(mode).warning }),
    encounters: (mode) => t('hotel.difficulty.encounters.' + mode),
    hearts: (mode) => (rulesFor(mode).hearts ? t('hotel.difficulty.hearts', { count: rulesFor(mode).hearts }) : t('hotel.difficulty.hearts.none')),
    wrongDoor: (mode) => t(rulesFor(mode).hearts ? 'hotel.difficulty.wrongDoor.damage' : 'hotel.difficulty.wrongDoor.none'),
    sprint: (mode) => t('hotel.difficulty.sprint.' + mode),
    checkpoints: (mode) => rulesFor(mode).checkpoints.map(doorNumber).join(' ')
  };
  return modeTable({
    modes: DIFFICULTIES, current, onSelect,
    title: (mode) => t('hotel.difficulty.' + mode),
    state: (mode) => t(mode === current ? 'hotel.difficulty.current' : 'hotel.difficulty.select'),
    rows: Object.entries(rows).map(([key, text]) => [t('hotel.difficulty.row.' + key), text])
  });
}
