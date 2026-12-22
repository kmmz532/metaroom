# Minimal World example

第三者制作者向けの最小例。公開入口 `metaroom/world` だけを使い、
カウンター装置（increment / reset、上限10）をWorldRuntime上に作る。

- `device.js` — 装置の論理状態とWorldAction
- `manifest.json` — Package ID・version・必要なPlatform API範囲
- `plugin.js` — 再利用Pluginの最小例（公開contextのhooksだけを使う）

使い方の詳細は `docs/world-runtime.md` の「現在使える公開入口」を参照。
共有する場合は同じ入口の `createWorldHost` / `createWorldSharingEndpoint` を使う。
