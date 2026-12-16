// 色環。外側の輪で色相、内側の四角で彩度（横）と明度（縦）を選ぶ。
//   createColorWheel({ labels: { hue, tone, code }, onInput(color) }): color は '#rrggbb'
//   戻り値: { element, set(color) }
import { createElement as el } from '../../util.js';

const clamp = (v) => Math.min(1, Math.max(0, v));

// h は 0〜360、s・v は 0〜1
export function hsvToHex({ h, s, v }) {
  const channel = (n) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))))
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(5)}${channel(3)}${channel(1)}`;
}
export function hexToHsv(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
  const v = Math.max(r, g, b);
  const d = v - Math.min(r, g, b);
  let h = 0;
  if (d) h = v === r ? (g - b) / d : v === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: v ? d / v : 0, v };
}

const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };

export function createColorWheel({ labels, onInput }) {
  const element = el('div', 'color-wheel');
  const disc = el('div', 'color-wheel-disc');
  const ring = el('div', 'color-wheel-ring', { tabIndex: 0 });
  const tone = el('div', 'color-wheel-tone', { tabIndex: 0 });
  const ringKnob = el('span', 'color-wheel-knob');
  const toneKnob = el('span', 'color-wheel-knob');
  const code = el('input', 'color-wheel-code', { type: 'text', maxLength: 7, spellcheck: false });
  ring.setAttribute('role', 'slider');
  ring.setAttribute('aria-label', labels.hue);
  ring.setAttribute('aria-valuemax', '360');
  tone.setAttribute('role', 'slider');
  tone.setAttribute('aria-label', labels.tone);
  code.setAttribute('aria-label', labels.code);
  ring.append(ringKnob);
  tone.append(toneKnob);
  disc.append(ring, tone);
  element.append(disc, code);

  let hsv = { h: 0, s: 0, v: 1 };
  function show() {
    const hex = hsvToHex(hsv);
    const angle = (hsv.h * Math.PI) / 180;
    ringKnob.style.left = `${50 + Math.sin(angle) * 44}%`;
    ringKnob.style.top = `${50 - Math.cos(angle) * 44}%`;
    ringKnob.style.background = `hsl(${hsv.h} 100% 50%)`;
    toneKnob.style.left = `${hsv.s * 100}%`;
    toneKnob.style.top = `${(1 - hsv.v) * 100}%`;
    toneKnob.style.background = hex;
    tone.style.setProperty('--hue', `hsl(${hsv.h} 100% 50%)`);
    ring.setAttribute('aria-valuenow', String(Math.round(hsv.h)));
    tone.setAttribute('aria-valuenow', String(Math.round(hsv.v * 100)));
    tone.setAttribute('aria-valuetext', hex);
    if (document.activeElement !== code) code.value = hex;
    return hex;
  }
  // 無彩色では色相が決まらないため、前の色相を残す
  function set(hex) {
    const next = hexToHsv(hex);
    hsv = { h: next.s ? next.h : hsv.h, s: next.s, v: next.v };
    show();
  }
  function change(next) {
    hsv = { ...hsv, ...next };
    onInput(show());
  }

  function drag(target, pick) {
    target.addEventListener('pointerdown', (e) => {
      target.setPointerCapture(e.pointerId);
      pick(e, target.getBoundingClientRect());
    });
    target.addEventListener('pointermove', (e) => {
      if (target.hasPointerCapture(e.pointerId)) pick(e, target.getBoundingClientRect());
    });
  }
  drag(ring, (e, r) => {
    const angle = Math.atan2(e.clientX - r.left - r.width / 2, r.top + r.height / 2 - e.clientY);
    change({ h: ((angle * 180) / Math.PI + 360) % 360 });
  });
  drag(tone, (e, r) =>
    change({ s: clamp((e.clientX - r.left) / r.width), v: clamp(1 - (e.clientY - r.top) / r.height) })
  );

  function onArrow(target, move) {
    target.addEventListener('keydown', (e) => {
      if (!ARROWS[e.key]) return;
      e.preventDefault();
      move(...ARROWS[e.key]);
    });
  }
  onArrow(ring, (x, y) => change({ h: (hsv.h + (x + y) * 3 + 360) % 360 }));
  onArrow(tone, (x, y) => change({ s: clamp(hsv.s + x * 0.02), v: clamp(hsv.v + y * 0.02) }));

  code.addEventListener('input', () => {
    const hex = `#${code.value.trim().replace(/^#/, '').toLowerCase()}`;
    if (!/^#[0-9a-f]{6}$/.test(hex)) return;
    set(hex);
    onInput(hex);
  });
  code.addEventListener('blur', () => {
    code.value = hsvToHex(hsv);
  });
  return { element, set };
}
