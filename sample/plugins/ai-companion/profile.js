// AIの仲間の名前と見た目。仲間を動かしている参加者（Host か、1人のときの自分）だけが決める。
import { EntityObject } from 'metaroom';

export class CompanionProfile extends EntityObject {
  static state = { leader: null, profile: null };
  static actions = { set: { accepts: (v) => v !== null && typeof v === 'object', reach: Infinity } };

  // valid(profile): 使えるアバターと名前か
  constructor(valid) {
    super();
    this.valid = valid;
  }
  set(player, profile) {
    if (this.state.leader && this.state.leader !== player.id) return this.refuse('object.held');
    if (!this.valid(profile)) return this.refuse('object.unavailable');
    Object.assign(this.state, { leader: player.id, profile });
  }
  playerLeft(player) {
    if (this.state.leader === player.id) this.state.leader = null;
  }
}
