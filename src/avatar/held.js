// 右手に持った物を構える向きと、手の位置。自分のアバターと、ほかの参加者のアバターで共通に使う
import * as THREE from 'three';

const DEG = Math.PI / 180;
// 向き（ラジアン）。yaw は体の正面から左が正、pitch は上が正、roll は本人から見て右に傾ける向きが正
const LIMITS = [
  [-80 * DEG, 50 * DEG],
  [-60 * DEG, 80 * DEG],
  [-80 * DEG, 80 * DEG]
];
const NEUTRAL = [0, 0, 0];

// 可動域に収めた [yaw, pitch, roll]。値が正しくなければ正面
export const clampHeldAim = (aim) =>
  Array.isArray(aim) && aim.length === 3 && aim.every(Number.isFinite)
    ? aim.map((v, i) => THREE.MathUtils.clamp(v, ...LIMITS[i]))
    : [...NEUTRAL];

// カメラの向きに腕を合わせる量 [yaw, pitch]。カメラが体の前へ回るほど弱め、正面から見るときは構えたままにする
export function lookHeldAim(heading, direction) {
  const turn = Math.atan2(direction.x, direction.z) - heading;
  const yaw = Math.atan2(Math.sin(turn), Math.cos(turn));
  const follow = 1 - THREE.MathUtils.smoothstep(Math.abs(yaw), 60 * DEG, 110 * DEG);
  return [yaw * follow, Math.asin(THREE.MathUtils.clamp(direction.y, -1, 1)) * follow];
}

// 構えた向き（世界座標の単位ベクトル）
export function heldDirection(heading, [yaw, pitch], out) {
  const flat = Math.cos(pitch);
  return out.set(Math.sin(heading + yaw) * flat, Math.sin(pitch), Math.cos(heading + yaw) * flat);
}

// 手の位置（世界座標）。肩の高さを中心に aim の向きへ回す。
// pen（0〜1）は、胸の前で持つ構えから、ペンを顔の高さへ上げる構えへ移す量。lower は姿勢で下がる高さ（m）。
// firstPerson（0〜1）は、袖が視界を覆わないよう、手をカメラから離す量
export function heldTarget(actor, height, aim, pen, out, { lower = 0, draw = 1, push = 0, firstPerson = 0 } = {}) {
  const heading = actor.rotation.y;
  const [yaw, pitch] = aim;
  const mix = (a, b) => THREE.MathUtils.lerp(a, b, pen);
  const away = firstPerson * draw;
  const lateral = THREE.MathUtils.lerp(0.22, mix(0.15, 0.13), draw) + 0.03 * away;
  const pivot = mix(0.72, 0.8);
  const forward = THREE.MathUtils.lerp(-0.04, mix(0.28, 0.27), draw) + push + 0.12 * away;
  const up = THREE.MathUtils.lerp(0.48, mix(0.65, 0.9), draw) - pivot - 0.05 * away;
  const reach = forward * Math.cos(pitch) - up * Math.sin(pitch);
  const rise = up * Math.cos(pitch) + forward * Math.sin(pitch);
  return out.set(
    actor.position.x + height * (Math.sin(heading + yaw) * reach - Math.cos(heading) * lateral),
    actor.position.y + height * (pivot + rise) - lower,
    actor.position.z + height * (Math.cos(heading + yaw) * reach + Math.sin(heading) * lateral)
  );
}
