// スマホ用スティックとタッチボタンの要素を作る。
// HTML に同じ id の要素が既にあればそれを使い、無いものだけ作って body に足す。
// createPlayer の touchControls（既定オン、false で作らない）で使われる。見た目は metaroom.min.css
// （src/ui/style.css）にあり、タッチ操作のときだけ表示される。
const BUTTONS = [
  ['btn-touch-sit', 'metaroom.player.touch.sit', {}],
  ['btn-touch-prone', 'metaroom.player.touch.prone', { 'aria-pressed': 'false' }],
  ['btn-touch-crouch', 'metaroom.player.touch.crouch', { 'aria-pressed': 'false' }],
  ['btn-touch-jump', 'metaroom.player.touch.jump', {}]
];

export function ensureTouchControls(t = (key) => key, doc = document) {
  const created = [];
  const ensure = (id, make) => {
    let element = doc.getElementById(id);
    if (!element) {
      element = make();
      element.id = id;
      doc.body.append(element);
      created.push(element);
    }
    return element;
  };
  const base = ensure('joystick-base', () => {
    const element = doc.createElement('div');
    element.setAttribute('aria-hidden', 'true');
    const knob = doc.createElement('div');
    knob.id = 'joystick-knob';
    element.append(knob);
    return element;
  });
  const knob = doc.getElementById('joystick-knob');
  ensure('touch-actions', () => {
    const element = doc.createElement('div');
    element.className = 'touch-controls';
    for (const [id, label, attrs] of BUTTONS) {
      if (doc.getElementById(id)) continue;
      const button = doc.createElement('button');
      button.id = id;
      button.className = 'btn';
      button.type = 'button';
      button.textContent = t(label);
      for (const [name, value] of Object.entries(attrs)) button.setAttribute(name, value);
      element.append(button);
    }
    return element;
  });
  return { base, knob, created, dispose: () => created.forEach((element) => element.remove()) };
}
