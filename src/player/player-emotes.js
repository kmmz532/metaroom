// 自分のアバターのエモートと動作。定義の検索、共有できるかの判定、再生を扱う
import * as THREE from 'three';
import { AVATAR_ACTION_IDS } from '../avatar/actions.js';

//   actions: createAvatarActions の戻り値 / character: 自分の Character を返す関数
export function createPlayerEmotes({ host, actions, actor, avatar, headLook, heldAim, firstPerson, character }) {
  const emotes = () => (host.registries.has('emote') ? host.registries.of('emote') : null);
  // プラグインが登録した動作（エモートの一覧には出さず、マルチプレイで共有する）。値は (params) => 定義
  const avatarActions = () => (host.registries.has('avatar-action') ? host.registries.of('avatar-action') : null);
  // エモート・動作の定義（相手のアバターにも使う）
  function resolveEmote(id, params) {
    if (typeof id !== 'string') return null;
    return actions.resolve(id, params) ?? avatarActions()?.get(id)?.(params || {}) ?? emotes()?.get(id) ?? null;
  }
  const isSharedEmote = (id) =>
    AVATAR_ACTION_IDS.includes(id) || Boolean(avatarActions()?.has(id)) || Boolean(emotes()?.has(id));
  function playEmote(id, def = resolveEmote(id), params = null) {
    if (id) heldAim.setManual(false);
    character().playEmote(id, def, params);
  }
  // 腕を振る。2人称・3人称では顔の向いている方へ振る
  function startSwing() {
    const { emote } = character();
    if (emote.id === 'pickup' || emote.id === 'swing') return;
    const face = !firstPerson() && avatar.bones?.head ? headLook : null;
    actions.swingFacing.yaw = face?.yaw ?? 0;
    actions.swingFacing.pitch = face?.pitch ?? 0;
    playEmote('swing', actions.swing, { facing: [actions.swingFacing.yaw, actions.swingFacing.pitch] });
  }
  // 手を伸ばして point（世界座標）に触れる。右手に物を持っていれば左手を使う。
  // エモートなど、ほかの動作の途中では行わない。続けて触れる間は、腕を下ろさずに次の位置へ移す
  function reachFor(point, { hand = 'right' } = {}) {
    const { emote } = character();
    const { position } = actor;
    if (emote.id && emote.id !== 'reach') return;
    const t = emote.id === 'reach' ? Math.min(emote.t, emote.def.blendTime * emote.blend) : 0;
    const rise = (point.y - position.y) / (avatar.height || 1.6);
    // 指先が触れるよう、手首は体の側に残す
    const wrist = position.clone().setY(point.y).sub(point).clampLength(0, 0.1).add(point);
    const params = { position: wrist.toArray().map((v) => Math.round(v * 1000) / 1000), hand, low: THREE.MathUtils.clamp((0.42 - rise) / 0.42, 0, 1) };
    playEmote('reach', resolveEmote('reach', params), params);
    emote.t = t;
  }
  const isFirstPersonSwing = () => firstPerson() && character().emote.id === 'swing';
  return { emotes, resolveEmote, isSharedEmote, playEmote, startSwing, reachFor, isFirstPersonSwing };
}
