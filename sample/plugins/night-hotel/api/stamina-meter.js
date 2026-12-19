// The stamina bar above the item slots.
//
//   const meter = createStaminaMeter(container, label)
//   meter.update(stamina, visible): stamina is the value of createStamina()
export function createStaminaMeter(container, label) {
  const bar = document.createElement('progress');
  bar.max = 100;
  bar.value = 100;
  bar.className = 'night-hotel-stamina';
  bar.setAttribute('aria-label', label);
  const track = document.createElement('div');
  track.className = 'night-hotel-stamina-track';
  track.hidden = true;
  track.append(bar);
  container.append(track);
  return {
    update(stamina, visible) {
      track.hidden = !visible;
      bar.value = stamina.value;
      bar.dataset.spent = String(Boolean(stamina.spent));
    }
  };
}
