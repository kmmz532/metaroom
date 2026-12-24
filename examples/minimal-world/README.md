# Minimal World example

npm版で新しいワールドを始めるための雛形。参加者全員で共有するカウンター（+1 / Reset、上限10）を置く。

このフォルダーをリポジトリの外へコピーし、次を実行する。

```sh
npm init -y
npm pkg set type=module scripts.dev=vite "scripts.build=vite build --base=./"
npm install github:kmmz532/metaroom three@^0.168.0
npm install @pixiv/three-vrm@^3.1.5 peerjs@1.5.5 github:kmmz532/metaroom-avatar#ab3717d8c89991b0869fe49c5dfc3b4e83bc10f0 github:kmmz532/metaroom-p2p#5d13031a0646732924e4599dea3bb7bbf0a24c99
npm install --save-dev vite@^6.4.6
npm run dev      # 開発用サーバーで起動
npm run build    # dist/ にビルド。そのまま静的配信できる
```

metaroomはnpmに公開していないため、GitHubから取得する。`@pixiv/three-vrm` から `metaroom-p2p` まではアバターとマルチプレイに使用する。

- `index.html`：ページの本体
- `main.js`：アプリ・プレイヤー・プラグインの作成
- `plugin.js`：装置を置くプラグイン
- `device.js`：装置の状態と操作。画面なしでテストできる
- `manifest.json`：Package ID・version・必要なPlatform APIの範囲

`main.js` で登録していない機能は入らない。チャットは `metaroom/plugins/chat`、出入口は `metaroom/plugins/portal` を登録する。

- 物の作り方とテスト：[共有する物](../../docs/plugin-api.md#共有する物)
- 部屋と出入口：[部屋間の移動](../../docs/plugin-api.md#部屋間の移動portal)
- ビルドなしで始める場合：[script タグ版](../../docs/script-tag.md)
