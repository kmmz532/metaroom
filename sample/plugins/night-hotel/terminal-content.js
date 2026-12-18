import { DIFFICULTIES, rulesFor } from './game.js';
import { doorNumber } from '../../rooms/night-hotel/room-plan.js';

// The two modes side by side, read from the game's own rules so the text cannot drift from them.
// onSelect(mode): null for guests, who can only read the table.
export function difficultyTable(current, t, onSelect = null) {
  const table = document.createElement('table');
  table.className = 'hotel-terminal-modes';
  const addRow = (parent, label, contents) => {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = label;
    tr.append(th);
    DIFFICULTIES.forEach((mode, i) => {
      const td = document.createElement('td');
      td.dataset.current = String(mode === current);
      td.append(contents[i]);
      tr.append(td);
    });
    parent.append(tr);
  };
  const head = document.createElement('thead');
  const body = document.createElement('tbody');
  addRow(head, '', DIFFICULTIES.map((mode) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn';
    button.setAttribute('aria-pressed', String(mode === current));
    button.disabled = mode === current || !onSelect;
    button.append(t('hotel.difficulty.' + mode));
    if (mode === current || onSelect) {
      const state = document.createElement('small');
      state.textContent = t(mode === current ? 'hotel.difficulty.current' : 'hotel.difficulty.select');
      button.append(state);
    }
    button.addEventListener('click', () => onSelect?.(mode));
    return button;
  }));
  const rows = {
    warning: (mode) => t('hotel.difficulty.seconds', { count: rulesFor(mode).warning }),
    encounters: (mode) => t('hotel.difficulty.encounters.' + mode),
    wrongDoor: (mode) => t(rulesFor(mode).wrongDoorDamage ? 'hotel.difficulty.wrongDoor.damage' : 'hotel.difficulty.wrongDoor.none'),
    sprint: (mode) => t('hotel.difficulty.sprint.' + mode),
    checkpoints: (mode) => rulesFor(mode).checkpoints.map(doorNumber).join(' ')
  };
  for (const [key, text] of Object.entries(rows)) addRow(body, t('hotel.difficulty.row.' + key), DIFFICULTIES.map(text));
  table.append(head, body);
  return table;
}
