// 制作者向けAPIの、指定の検査。誤りは作る時点で理由付きのエラーにする
export function checkKeys(api, options, allowed) {
  if (!options || typeof options !== 'object' || Array.isArray(options))
    throw new Error(`${api}: オプションはオブジェクトで指定してください`);
  const unknown = Object.keys(options).filter((key) => !allowed.has(key));
  if (unknown.length)
    throw new Error(`${api}: 知らないオプション ${unknown.join('・')}（使えるのは ${[...allowed].join('・')}）`);
}

export function positive(api, name, value) {
  if (!Number.isFinite(value) || value <= 0)
    throw new Error(`${api}: ${name} は正の数で指定してください（${value}）`);
  return value;
}
