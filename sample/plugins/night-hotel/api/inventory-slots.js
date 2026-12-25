// The row of item slots at the bottom of the HUD, and the number keys that press them.
//
//   const bag = createInventorySlots({ container, emptyLabel, onUse(index), onDiscard(index) })
//   bag.set(index, item, { active, disabled }): item is null or { id, label, image, charge (0-100) }
//   registerSlotKeys({ hooks, app, enabled, press(index) }): keys 1-5 while enabled() is true
//
// onDiscard is optional. It runs on a right click, and on a long press of a touch.
const HOLD_MS = 700;

const setText = (element, text) => { if (element.textContent !== text) element.textContent = text; };

export function createInventorySlots({ container, emptyLabel, count = 5, onUse, onDiscard = null }) {
  let hold = null;
  let held = false;
  const cancel = () => { clearTimeout(hold); hold = null; };
  const slots = Array.from({ length: count }, (_, index) => {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'night-hotel-slot';
    const number = document.createElement('small'), image = document.createElement('img');
    const label = document.createElement('span'), charge = document.createElement('b');
    number.textContent = String(index + 1);
    image.alt = '';
    image.hidden = true;
    node.append(number, image, label, charge);
    container.append(node);
    node.addEventListener('click', () => {
      // The click at the end of a long press would use the item that moved into this slot.
      if (held) { held = false; return; }
      onUse(index);
    });
    node.addEventListener('pointerdown', (event) => {
      event.stopPropagation();
      held = false;
      if (!onDiscard || event.pointerType !== 'touch') return;
      cancel();
      hold = setTimeout(() => { hold = null; held = true; onDiscard(index); }, HOLD_MS);
    });
    if (onDiscard) {
      for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) node.addEventListener(type, cancel);
      node.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        if (event.pointerType !== 'touch') onDiscard(index);
      });
    }
    return { node, image, label, charge, shown: null };
  });
  return {
    nodes: slots.map((slot) => slot.node),
    set(index, item, { active = false, disabled = false } = {}) {
      const slot = slots[index], { node, image, label } = slot;
      const shown = item ? `${item.id}\n${item.label}\n${item.image ?? ''}` : '';
      if (slot.shown !== shown) {
        slot.shown = shown;
        node.dataset.item = item?.id ?? '';
        image.hidden = !item?.image;
        if (item?.image) image.src = item.image;
        else image.removeAttribute('src');
        setText(label, item?.label ?? '');
        node.title = item?.label ?? '';
        node.setAttribute('aria-label', item?.label || emptyLabel);
      }
      const charge = item?.charge ?? null;
      setText(slot.charge, charge === null ? '' : Math.ceil(charge) + '%');
      // The label stays readable when there is no picture.
      node.dataset.meter = String(charge !== null && Boolean(item.image));
      node.dataset.low = String(charge !== null && charge < 20);
      if (charge !== null) node.style.setProperty('--charge', Math.max(0, Math.min(100, charge)) + '%');
      node.dataset.empty = String(!item);
      node.dataset.active = String(Boolean(item) && active);
      node.setAttribute('aria-pressed', String(Boolean(item) && active));
      node.disabled = !item || disabled;
    },
    dispose: cancel
  };
}

// Not a key binding: a binding would move the keys of the other actions that use the same numbers.
export function registerSlotKeys({ hooks, app, enabled, press, count = 5 }) {
  return hooks.guard('input:keydown', (event) => {
    const index = Number(/^Digit([1-9])$/.exec(event.code)?.[1]) - 1;
    if (!(index >= 0 && index < count) || !enabled() || event.repeat || event.ctrlKey || event.altKey || event.metaKey ||
        app.ui.modal.isOpen() || app.menu.state.open || app.ui.dialog.isDialogOpen() || event.target.closest?.('input, textarea')) return true;
    event.preventDefault();
    press(index);
    return false;
  });
}
