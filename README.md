# metaroom
Webブラウザで動く3Dの部屋を作るためのライブラリ。
アバターで部屋を歩き回り、ほかの参加者と同じ部屋に入れる。

部屋の形状は「ワールド」、部屋の中の仕掛け（オブジェクト移動、ブラウザを表示するオブジェクト、チャット、エモートなど）は「プラグイン」として、利用する側が渡す。構成は [docs/architecture.md](docs/architecture.md) を参照。

## サンプル
`sample/` に、metaroom の部品だけで作ったサンプルの部屋を置いている。歩行、アバターの読み込み（VRM・PMX・FBX・GLB・ZIP・unitypackage）、エモート、着席、視点の切り替え、写真モード、Webカメラによる表情の追跡、マルチプレイとチャット、設定画面と、プラグインの見本（`sample/plugins/lamp`）を含む。GitHub Pages で配信している（https://kmmz.jp/metaroom/）。

```sh
npm run sample        # 開発用のサーバーで開く
npm run sample:build  # dist-sample/ に書き出す
```

## 開発
```sh
npm install
npm test
npm run lint
```

## 効果音
audio プラグインの既定の音（`src/plugins/audio/assets/`）は、Freesound の CC0 素材から切り出し、長さと音量を調整したもの。

| 音 | Freesound の素材 |
| --- | --- |
| 足音（`footstep-1`〜`footstep-3`） | [Walking on Tile Floor.wav](https://freesound.org/people/Flem0527/sounds/630020/)（Flem0527） |
| クリック（`click`） | [Mouse Click](https://freesound.org/people/HunteR4708/sounds/256455/)（HunteR4708） |
