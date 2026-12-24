// 空間に線を描くペンの規則。描画・入力・通信に依存しない。
import { EntityObject } from '../../world/entity/entity-object.js';
import { decodePoints, encodePoint, encodePoints } from './codec.js';

export const COLORS = [0xff635c, 0x4cc9f0, 0xf9d65c, 0xffffff];
export const WIDTHS = [0.012, 0.025, 0.045];
export const MAX_STROKES = 32;
const MAX_POINTS = 256;
const MIN_STEP = 0.025;
const ERASE_RADIUS = 0.35;
const CEILING = 5;

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const indexOf = (list) => ({ accepts: (v) => Number.isInteger(v) && v >= 0 && v < list.length, reach: Infinity });
const flag = { accepts: (v) => typeof v === 'boolean', reach: Infinity };

// 線1本。描いている線だけが変わるように、線ごとに1つの物にする。order が 0 なら未使用
export class PenStroke extends EntityObject {
  static state = { order: 0, color: 0, width: 0, data: '' };
  #decoded = { data: '', points: [] };

  get used() { return this.state.order > 0; }
  get points() {
    const { data } = this.state;
    if (this.#decoded.data !== data) this.#decoded = { data, points: decodePoints(data) };
    return this.#decoded.points;
  }
  write(order, color, width, points = []) {
    Object.assign(this.state, { order, color, width, data: encodePoints(points) });
  }
  clear() { this.write(0, 0, 0); }
  add(point) { this.state.data += encodePoint(point, this.points.at(-1)); }
}

export class SpatialPen extends EntityObject {
  // tip: ペン先の位置。current: 描いている線の番号
  static state = { heldBy: null, tip: null, color: null, width: 0, erasing: false, drawing: false, current: null };
  static actions = {
    pickUp: {},
    putBack: { reach: Infinity },
    draw: flag,
    setErasing: flag,
    setColor: indexOf(COLORS),
    setWidth: indexOf(WIDTHS),
    undo: { reach: Infinity }
  };

  // strokes: このペンで描く線（PenStroke）。rest: 置き場所。bounds: 描ける範囲
  constructor({ strokes, rest, bounds, color = 0 }) {
    super();
    Object.assign(this, { strokes, rest, bounds, initialColor: color });
  }
  get color() { return this.state.color ?? this.initialColor; }

  pickUp(player) {
    if (this.state.heldBy) return this.refuse('object.held');
    this.state.heldBy = player.id;
    this.follow(player.point(`${this.id}.grip`));
  }
  putBack(player) {
    if (this.state.heldBy !== player.id) return this.refuse('object.notHeld');
    this.#stop();
    this.follow(null);
    this.position = this.rest;
    Object.assign(this.state, { heldBy: null, tip: null, erasing: false });
  }
  playerLeft(player) { this.putBack(player); }
  draw(player, on) {
    // 手を離れた後に届く「描き終わり」は、断る必要がない
    if (this.state.heldBy !== player.id) return on ? this.refuse('object.notHeld') : undefined;
    this.#stop();
    this.state.drawing = on;
  }
  setErasing(player, on) { return this.#set(player, 'erasing', on); }
  setColor(player, color) { return this.#set(player, 'color', color); }
  setWidth(player, width) { return this.#set(player, 'width', width); }
  undo(player) {
    if (this.state.heldBy !== player.id) return this.refuse('object.notHeld');
    this.state.current = null;
    this.#latest()?.clear();
  }

  awake() { return this.state.heldBy !== null; }
  tick() {
    const tip = this.world.player(this.state.heldBy)?.at(`${this.id}.tip`);
    if (!tip) return;
    this.state.tip = { x: tip.x, y: tip.y, z: tip.z };
    if (!this.state.drawing || !this.#inside(tip)) return;
    const point = [tip.x, tip.y, tip.z].map((n) => Math.round(n * 100) / 100);
    if (this.state.erasing) this.#erase(point);
    else this.#extend(point);
  }

  #set(player, key, value) {
    if (this.state.heldBy !== player.id) return this.refuse('object.notHeld');
    this.state[key] = value;
    this.state.current = null;
  }
  #stop() {
    this.state.drawing = false;
    this.state.current = null;
  }
  #inside({ x, y, z }) {
    const { minX, maxX, minZ, maxZ } = this.bounds;
    return x >= minX && x <= maxX && z >= minZ && z <= maxZ && y >= 0 && y <= CEILING;
  }
  #latest() {
    return this.strokes.filter((stroke) => stroke.used).sort((a, b) => b.state.order - a.state.order)[0];
  }
  // 新しい線。空きがなければ、いちばん古い線を消して使う
  #begin(color, width, points) {
    const order = (this.#latest()?.state.order ?? 0) + 1;
    const stroke = this.strokes.reduce((a, b) => (b.state.order < a.state.order ? b : a));
    stroke.write(order, color, width, points);
    return stroke;
  }
  #extend(point) {
    let stroke = this.strokes[this.state.current];
    if (stroke?.points.length && distance(point, stroke.points.at(-1)) < MIN_STEP) return;
    if (!stroke || stroke.points.length >= MAX_POINTS) {
      stroke = this.#begin(this.color, this.state.width);
      this.state.current = this.strokes.indexOf(stroke);
    }
    stroke.add(point);
  }
  // ペン先に近い点を除き、残った両側を別の線にする
  #erase(tip) {
    const near = (p) => distance(p, tip) < ERASE_RADIUS;
    for (const stroke of this.strokes.filter(({ used, points }) => used && points.some(near))) {
      const { color, width } = stroke.state;
      const rest = [[]];
      for (const p of stroke.points) {
        if (!near(p)) rest.at(-1).push(p);
        else if (rest.at(-1).length) rest.push([]);
      }
      stroke.clear();
      for (const points of rest) if (points.length > 1) this.#begin(color, width, points);
    }
  }
}
