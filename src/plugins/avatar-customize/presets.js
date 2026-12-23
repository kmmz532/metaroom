// カスタマイズのプリセット。名前と設定値（model.js の value）の組を並べたもの。
// 値はアバターの定義で掃除してから使うので、別のアバターに適用しても
// 定義にない色・選択肢は落ちるだけ。保存は index.js が prefs で行う
import { readCustomValue } from '../../avatar/appearance-model.js';

export const MAX_PRESETS = 50;
const MAX_NAME = 40;

// 保存された値から、使えるプリセットだけを取り出す（壊れた保存・引き継ぎに耐える）
export function cleanPresets(value) {
  if (!Array.isArray(value)) return [];
  const result = [];
  const seen = new Set();
  for (const preset of value) {
    const name = typeof preset?.name === 'string' ? preset.name.trim().slice(0, MAX_NAME) : '';
    const custom = readCustomValue(preset?.value);
    if (!name || !custom || seen.has(name)) continue;
    seen.add(name);
    result.push({ name, value: custom });
    if (result.length >= MAX_PRESETS) break;
  }
  return result;
}

// 同じ名前は上書きする。名前が空・値が不正・上限を超えたら null（理由は呼び出し側で表示）
export function addPreset(presets, name, value) {
  const trimmed = typeof name === 'string' ? name.trim().slice(0, MAX_NAME) : '';
  const custom = readCustomValue(value);
  if (!trimmed || !custom) return null;
  const rest = cleanPresets(presets).filter((preset) => preset.name !== trimmed);
  if (rest.length >= MAX_PRESETS) return null;
  // 値は複製して持つ（編集中の値と参照を共有しない）
  return [...rest, { name: trimmed, value: JSON.parse(JSON.stringify(custom)) }];
}

export function removePreset(presets, name) {
  return cleanPresets(presets).filter((preset) => preset.name !== name);
}

// 引き継ぎ（carry）の統合。名前が同じものは引き継いだ側を優先する
export function mergePresets(current, carried) {
  const byName = new Map(cleanPresets(current).map((preset) => [preset.name, preset]));
  for (const preset of cleanPresets(carried)) byName.set(preset.name, preset);
  return [...byName.values()].slice(0, MAX_PRESETS);
}
