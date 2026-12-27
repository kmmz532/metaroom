// 押す順番が合うと受け付ける盤。番号・文字・記号のどれでもよい。状態は参加者全員で共有する。
//   const pad = new Keypad({ code: '2348' });
//   entities.place('keypad', pad, { position: [1, 1.3, -2.9], view: new KeypadView(pad), label: '番号盤' });
// 受け付けた後の動きは、ほかの物から world.object('keypad').state.accepted を読んで決める（Door の locked など）
import * as THREE from 'three';
import { staticCanvasTexture } from '../../canvas-texture.js';
import { EntityObject } from '../../world/entity/entity-object.js';
import { ObjectView } from '../../world/entity/object-view.js';
import { surfaceMesh } from '../../surfaces.js';

const CLEAR = 'clear';
const NUMBERS = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], [CLEAR, '0', null]];

export class Keypad extends EntityObject {
  static state = { input: [], accepted: false, mistakes: 0 };
  static actions = {
    press: { label: 'object.press', accepts: (key) => typeof key === 'string' && key.length <= 16 },
    clear: { label: 'object.clear' }
  };
  /**
   * @param {object} options
   * @param {string | string[]} options.code 正しい順番。2文字以上のキーを使う場合は配列にする
   * @param {(string | null)[][]} [options.keys] キーの並び。'clear' は入力を消すキー、null は空き
   * @param {(world: object) => (string | true | null | false)} [options.locked] 押せない間は理由の文か true を返す
   */
  constructor({ code, keys = NUMBERS, locked = null } = {}) {
    super();
    const order = typeof code === 'string' ? [...code] : code;
    if (!Array.isArray(order) || !order.length) throw new TypeError('Keypad: code（正しい順番）を文字列か配列で指定してください');
    const missing = order.filter((key) => key === CLEAR || !keys.flat().includes(key));
    if (missing.length) throw new Error(`Keypad: code の ${missing.join('・')} が keys にありません`);
    if (locked !== null && typeof locked !== 'function') throw new TypeError('Keypad: locked は、押せない間に理由を返す関数にしてください');
    Object.assign(this, { code: order, keys, locked });
  }
  press(_player, key) {
    const { state } = this;
    if (state.accepted || !this.keys.flat().includes(key)) return;
    const reason = this.locked?.(this.world);
    if (reason) return this.refuse(reason === true ? 'object.locked' : reason);
    state.input = [...state.input, key];
    if (state.input.length < this.code.length) return;
    if (state.input.every((value, i) => value === this.code[i])) state.accepted = true;
    else state.mistakes++;
    state.input = [];
  }
  clear() {
    if (!this.state.accepted) this.state.input = [];
  }
}

const PITCH = 0.085, KEY = 0.068;

// 盤の見た目。背面が原点の位置にあるため、壁の表面にそのまま置ける
//   color: 盤の色 / keyColor・ink: キーの色と文字の色 / hidden: true で入力した内容を ● で隠す
export class KeypadView extends ObjectView {
  constructor(pad, { color = 0x3a4046, surface = 'metal', keyColor = '#d5d3ca', ink = '#24272a', hidden = false } = {}) {
    super(pad);
    Object.assign(this, { hidden, seen: null, shown: '', failedFor: 0, pressed: new Map() });
    const { keys } = pad;
    const columns = Math.max(...keys.map((row) => row.length));
    const width = Math.max(columns * PITCH, 0.2) + 0.05, height = keys.length * PITCH + 0.16;
    const plate = surfaceMesh(new THREE.BoxGeometry(width, height, 0.03), surface, { color });
    plate.position.z = 0.015;
    this.add(plate);

    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [512, 128];
    this.screen = canvas;
    this.map = new THREE.CanvasTexture(canvas);
    this.map.colorSpace = THREE.SRGBColorSpace;
    const top = height / 2;
    const bezel = surfaceMesh(new THREE.BoxGeometry(width - 0.04, 0.075, 0.012), 'metal', { color: 0x16191b });
    bezel.position.set(0, top - 0.065, 0.034);
    const display = new THREE.Mesh(new THREE.PlaneGeometry(width - 0.06, (width - 0.06) / 4), new THREE.MeshBasicMaterial({ map: this.map }));
    display.position.set(0, top - 0.065, 0.0435);
    this.add(bezel, display);

    keys.forEach((row, r) => row.forEach((key, c) => {
      if (key === null) return;
      const side = new THREE.MeshStandardMaterial({ color: keyColor, roughness: 0.6 });
      const face = new THREE.MeshStandardMaterial({ map: this.#keyFace(key === CLEAR ? '消' : key, keyColor, ink), roughness: 0.55 });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(KEY, KEY, 0.018), [side, side, side, side, face, side]);
      mesh.position.set((c - (row.length - 1) / 2) * PITCH, top - 0.15 - r * PITCH, 0.037);
      mesh.castShadow = true;
      this.add(mesh);
      if (key === CLEAR) this.button(mesh, 'clear');
      else this.button(mesh, 'press', key, { label: key });
    }));
  }
  #keyFace(text, background, ink) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = ink;
    ctx.font = `bold ${text.length > 1 ? 44 : 78}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 64, 68, 112);
    const map = staticCanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }
  animating() { return this.failedFor > 0; }
  update(dt = 0) {
    const { input, accepted, mistakes } = this.object.state;
    if (this.seen) {
      if (accepted && !this.seen.accepted) this.playSound('audio/unlock');
      if (mistakes > this.seen.mistakes) {
        this.playSound('audio/error');
        this.failedFor = 1.2;
      }
    }
    this.seen = { accepted, mistakes };
    this.failedFor = input.length ? 0 : Math.max(0, this.failedFor - dt);
    const [text, color] = accepted ? ['OPEN', '#7dffa6'] : this.failedFor > 0 ? ['ERROR', '#ff7a6b']
      : [this.object.code.map((_, i) => (input[i] === undefined ? '-' : this.hidden ? '●' : input[i])).join(' '), '#ffd889'];
    if (text === this.shown) return;
    this.shown = text;
    const ctx = this.screen.getContext('2d');
    ctx.fillStyle = '#0b1310';
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = color;
    ctx.font = 'bold 84px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, 68, 480);
    this.map.needsUpdate = true;
  }
}
