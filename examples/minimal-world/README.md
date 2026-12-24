# Minimal World example

第三者制作者向けの最小例。公開入口 `metaroom/world` だけを使用し、
参加者全員で共有するカウンター装置（increment / reset、上限10）を作る。

- `device.js` — 装置の状態と操作
- `manifest.json` — Package ID・version・必要なPlatform API範囲
- `plugin.js` — 装置を置くPluginの最小例（公開contextの `entities` だけを使用する）

使い方の詳細は `docs/plugin-api.md` の「共有する物」を参照。通信を扱うコードは不要である。
