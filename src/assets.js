// 音・画像などの素材を名前（拡張子を除いたパス。'audio/click' など）から引く。
// 引く順番は、登録先 asset（プラグインが登録した URL）→ files（アプリの assets/ と metaroom の assets/。
// アプリの側が優先。virtual:metaroom-assets が作る）
//
//   const assets = createAssets({ files, registries })
//   assets.url(name): 素材の URL。見つからなければ null / assets.names(prefix): prefix で始まる名前の一覧
export function createAssets({ files = {}, registries } = {}) {
  const registered = () => (registries?.has('asset') ? registries.of('asset') : null);
  return {
    url: (name) => registered()?.get(name) ?? files[name] ?? null,
    names(prefix = '') {
      const all = new Set([
        ...Object.keys(files),
        ...(registered()
          ?.entries()
          .map(([name]) => name) ?? [])
      ]);
      return [...all].filter((name) => name.startsWith(prefix)).sort();
    }
  };
}
