// VRChat SDK 3.10.7 のパフォーマンスランクの上限（各 Excellent・Good・Medium・Poor の設定ファイルの値）。
// 書き出すモデルに含まれる項目だけを扱う
export const RANKS = ['Excellent', 'Good', 'Medium', 'Poor', 'VeryPoor'];
const KEYS = ['triangles', 'skinnedMeshes', 'materials', 'bones', 'textureMegabytes',
  'physBones', 'physBoneTransforms', 'physBoneColliders', 'physBoneChecks'];
const table = (rows) => Object.fromEntries(rows.map((values, i) =>
  [RANKS[i], Object.freeze(Object.fromEntries(values.map((value, k) => [KEYS[k], value])))]));

export const RANK_LIMITS = Object.freeze({
  pc: table([
    [32000, 1, 4, 75, 40, 4, 16, 4, 32],
    [70000, 2, 8, 150, 75, 8, 64, 8, 128],
    [70000, 8, 16, 256, 110, 16, 128, 16, 256],
    [70000, 16, 32, 400, 150, 32, 256, 32, 512]
  ]),
  quest: table([
    [7500, 1, 1, 75, 10, 0, 0, 0, 0],
    [10000, 1, 1, 90, 18, 4, 16, 4, 16],
    [15000, 2, 2, 150, 25, 6, 32, 8, 32],
    [20000, 2, 4, 150, 40, 8, 64, 16, 64]
  ])
});

// 項目ごとのランクと、最も悪い項目で決まる全体のランク
export function rankOf(stats, platform) {
  const limits = RANK_LIMITS[platform];
  const items = KEYS.map((key) => {
    const value = stats[key] ?? 0;
    return { key, value, rank: RANKS.slice(0, 4).find((rank) => value <= limits[rank][key]) ?? 'VeryPoor' };
  });
  return { items, rank: RANKS[Math.max(...items.map(({ rank }) => RANKS.indexOf(rank)))] };
}
