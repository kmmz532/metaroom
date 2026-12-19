// The frames of the screens both horror games show. Each game gives its own text and styles them
// under its own class, so the layout and the operation stay the same.
//
//   tabbedView({ id, label, tabs: [[key, text]], selected, onSelect(key, focus), crest }) -> { body, panel, focus(target) }
//   modeTable({ modes, current, title(mode), state(mode), rows: [[label, (mode) => text]], onSelect }) -> table
//   slotGrid([{ title, note, disabled, run, image, detail }]) -> element
//   resultBody({ lead, title, cause, metrics: [[label, value]], details: [[label, value]], note, actions: [{ label, run, primary }] })
export function element(tag, { text, className, children = [], ...attributes } = {}) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

function button(text, run, className = 'btn') {
  const node = element('button', { text, className, type: 'button' });
  if (run) node.addEventListener('click', run);
  return node;
}

export function tabbedView({ id, label, tabs, selected, onSelect, crest = true }) {
  const nav = element('nav', { className: 'hotel-terminal-nav', role: 'tablist', 'aria-label': label });
  for (const [i, [key, text]] of tabs.entries()) {
    const tab = button(text, () => onSelect(key, 'tab'), '');
    tab.id = `${id}-tab-${key}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', id + '-panel');
    tab.setAttribute('aria-selected', String(key === selected));
    tab.tabIndex = key === selected ? 0 : -1;
    tab.addEventListener('keydown', (event) => {
      const next = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      onSelect(tabs[next][0], 'tab');
    });
    nav.append(tab);
  }
  const panel = element('div', { className: 'hotel-terminal-panel', id: id + '-panel', role: 'tabpanel', 'aria-labelledby': `${id}-tab-${selected}` });
  panel.tabIndex = 0;
  const header = element('header', { children: [...(crest ? [element('span', { className: 'hotel-terminal-crest', 'aria-hidden': 'true' })] : []), nav] });
  return {
    body: element('div', { className: 'night-hotel-terminal', children: [header, panel] }),
    panel,
    focus(target) {
      if (target === 'tab') nav.querySelector('[aria-selected="true"]')?.focus({ preventScroll: true });
      else if (target === 'panel') (panel.querySelector('button:not(:disabled)') ?? panel).focus({ preventScroll: true });
    }
  };
}

// The modes side by side. onSelect: null for guests, who can only read the table.
export function modeTable({ modes, current, title, state, rows, onSelect = null }) {
  const row = (label, contents) => element('tr', { children: [
    element('th', { text: label, scope: 'row' }),
    ...modes.map((mode, i) => element('td', { 'data-current': String(mode === current), children: [contents[i]] }))
  ] });
  const heads = modes.map((mode) => {
    const node = button(title(mode), () => onSelect?.(mode));
    node.setAttribute('aria-pressed', String(mode === current));
    node.disabled = mode === current || !onSelect;
    if (mode === current || onSelect) node.append(element('small', { text: state(mode) }));
    return node;
  });
  return element('table', { className: 'hotel-terminal-modes', children: [
    element('thead', { children: [row('', heads)] }),
    element('tbody', { children: rows.map(([label, text]) => row(label, modes.map(text))) })
  ] });
}

export function slotGrid(slots) {
  return element('div', { className: 'hotel-terminal-slots', children: slots.map(({ title, note, disabled, run, image, detail }) => {
    const node = button(undefined, run);
    if (image) node.append(element('img', { src: image, alt: '' }));
    node.append(element('strong', { text: title }), ...(detail ? [element('span', { text: detail })] : []), element('small', { text: note }));
    node.disabled = Boolean(disabled);
    return node;
  }) });
}

export function resultActions(actions, note) {
  return element('div', { className: 'night-hotel-result-actions', children: [
    ...(note ? [element('p', { text: note, className: 'night-hotel-result-note' })] : []),
    ...actions.map(({ label, run, primary }) => button(label, run, 'btn' + (primary ? ' night-hotel-result-primary' : '')))
  ] });
}

export function resultBody({ lead, title, cause, metrics, details, note }) {
  const pair = ([label, value]) => element('div', { children: [element('small', { text: label }), element('strong', { text: value })] });
  return element('div', { className: 'night-hotel-result', children: [
    element('div', { className: 'night-hotel-result-summary', children: [
      element('small', { text: lead }), element('strong', { text: title }), ...(cause ? [element('p', { text: cause })] : [])
    ] }),
    element('div', { className: 'night-hotel-result-metrics', children: metrics.map(pair) }),
    element('dl', { className: 'night-hotel-result-details', children: details.flatMap(([label, value]) => [element('dt', { text: label }), element('dd', { text: String(value) })]) }),
    ...(note ? [element('p', { text: note, className: 'night-hotel-result-note' })] : [])
  ] });
}
