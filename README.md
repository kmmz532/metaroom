# metaroom
Webブラウザで動く3Dの部屋を作るためのライブラリ。
アバターで部屋を歩き回り、ほかの参加者と同じ部屋に入れる。

部屋の形状は「ワールド」、部屋の中の仕掛け（オブジェクト移動、ブラウザを表示するオブジェクト、チャット、エモートなど）は「プラグイン」として、利用する側が渡す。構成は [docs/architecture.md](docs/architecture.md) を参照。

## サンプル
`sample/` に、metaroom の部品だけで作ったサンプルの部屋を置いている。歩行（キーボード・タッチ操作）、アバターの読み込み（VRM・PMX・FBX・GLB・ZIP・unitypackage）、エモート、着席、視点の切り替え、写真モード、Webカメラによる表情の追跡、マルチプレイとチャット、設定画面、AIの仲間 MetAI（ミーティ、[`sample/plugins/ai-companion`](sample/plugins/ai-companion/README.md)、既定はオフ）を含む。GitHub Pages で配信している（https://kmmz.jp/metaroom/）。

```sh
npm run sample        # 開発用のサーバーで開く
npm run sample:build  # dist-sample/ に書き出す
```

プラグインの実装例として `sample/plugins/lamp` を収録している（通常のサンプルでは読み込まない）。

サンプル内の探索ホラーゲーム [Night Hotel](sample/rooms/night-hotel/README.md) はロビーの HOTEL 扉から遊べる。

標準アバターは `sample/avatars/` に置いている（CC0 1.0）。VRM を追加すると自動で選択肢に加わる。表示名と身長は `avatars.json` で指定する。

| ファイル | 名前 |
| --- | --- |
| `pixel.vrm` | 紬 |
| `voxel.vrm` | 凪 |
| `kernel.vrm` | カーネル |
| `shell.vrm` | シェル |

## 開発
開発方針・調査・現在地は [開発資料](docs/README.md) を参照。

```sh
npm install
npm run check       # lint とテストをまとめて実行する（push の前に実行する）
npm run test:watch  # 変更に関係するテストだけを再実行する
node --test sample/test/night-hotel.test.mjs  # 1ファイルだけ実行する
```

## 効果音
audio プラグインの既定の足音（`src/plugins/audio/assets/`）は、Freesound の CC0 素材から切り出し、長さと音量を調整したもの。UI 用のクリック音（`click`）は生成した音。

| 音 | Freesound の素材 |
| --- | --- |
| 足音（`footstep-1`〜`footstep-3`） | [Walking on Tile Floor.wav](https://freesound.org/people/Flem0527/sounds/630020/)（Flem0527） |
