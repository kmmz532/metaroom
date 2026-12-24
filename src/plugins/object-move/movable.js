// 動かせる物の規則。動かしている間は1人だけが持ち、置いた位置だけを共有する。
import { EntityObject } from '../../world/entity/entity-object.js';

export class Movable extends EntityObject {
  // place: [x, ワールドの z, 向き, 部屋の ID]。null なら最初の位置
  static state = { place: null, heldBy: null };
  static actions = {
    hold: { reach: Infinity },
    release: { reach: Infinity },
    put: {
      accepts: (v) => Array.isArray(v) && v.length === 4 && v.slice(0, 3).every(Number.isFinite) && typeof v[3] === 'string',
      reach: Infinity
    }
  };

  // canPlace(place): 部屋の形とほかの物から、置けるかを返す
  constructor({ canPlace = () => true } = {}) {
    super();
    this.canPlace = canPlace;
  }
  hold(player) {
    if (this.state.heldBy && this.state.heldBy !== player.id) return this.refuse('objectMove.busy');
    this.state.heldBy = player.id;
  }
  release(player) {
    if (this.state.heldBy === player.id) this.state.heldBy = null;
  }
  put(player, place) {
    if (this.state.heldBy !== player.id) return this.refuse('objectMove.busy');
    if (!this.canPlace(place)) return this.refuse('objectMove.cannotPlace');
    this.state.place = place;
    this.state.heldBy = null;
  }
  playerLeft(player) { this.release(player); }
}
