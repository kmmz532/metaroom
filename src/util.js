// 共通の小さな関数（アプリとプラグインからも利用する）

// 角度を -π〜π に収める
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// DOM 要素を作り、クラスとプロパティ（textContent など）をまとめて設定する
export const createElement = (tag, className = '', props = {}) =>
  Object.assign(document.createElement(tag), { className, ...props });

// 物と、その親がすべて表示されているか
export const isShown = (object) => {
  for (let o = object; o; o = o.parent) if (!o.visible) return false;
  return Boolean(object);
};
