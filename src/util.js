// 共通の小さな関数（アプリとプラグインからも利用する）

// 角度を -π〜π に収める
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Frame-rate independent interpolation, shared by local, remote and AI actors.
export const motionBlend = (dt, rate) => -Math.expm1(-Math.max(0, dt) * Math.max(0, rate));
export const dampHeading = (from, to, dt, rate) => from + wrapAngle(to - from) * motionBlend(dt, rate);

// DOM 要素を作り、クラスとプロパティ（textContent など）をまとめて設定する
export const createElement = (tag, className = '', props = {}) =>
  Object.assign(document.createElement(tag), { className, ...props });

// 物と、その親がすべて表示されているか
export const isShown = (object) => {
  for (let o = object; o; o = o.parent) if (!o.visible) return false;
  return Boolean(object);
};

// Exponential speed response with independent acceleration and deceleration rates.
export function dampSpeed(current, target, dt, acceleration, deceleration = acceleration) {
  return current + (target - current) * motionBlend(dt, target > current ? acceleration : deceleration);
}
