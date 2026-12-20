// アバターの身長倍率。モデル本来の高さに対する倍率として扱い、モデルを変えても設定を引き継ぐ。
export const MIN_AVATAR_HEIGHT_SCALE = 0.6;
export const MAX_AVATAR_HEIGHT_SCALE = 1.5;
export const AVATAR_HEIGHT_SCALE_STEP = 0.001;

export function clampAvatarHeightScale(value, fallback = 1) {
  const number = Number.isFinite(value) ? value : (Number.isFinite(fallback) ? fallback : 1);
  const rounded = Math.round(number / AVATAR_HEIGHT_SCALE_STEP) * AVATAR_HEIGHT_SCALE_STEP;
  return Math.min(MAX_AVATAR_HEIGHT_SCALE, Math.max(MIN_AVATAR_HEIGHT_SCALE, rounded));
}

export function scaledAvatarHeight(baseHeight, scale) {
  return Math.max(0.1, Number(baseHeight) || 0.1) * clampAvatarHeightScale(scale);
}
