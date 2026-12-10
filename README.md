# metaroom
Webブラウザで動く3Dの部屋を作るためのライブラリ。
アバターで部屋を歩き回り、ほかの参加者と同じ部屋に入れる。

部屋の形状は「ワールド」、部屋の中の仕掛け（オブジェクト移動、ブラウザを表示するオブジェクト、チャット、エモートなど）は「プラグイン」として、利用する側が渡す。構成は [docs/architecture.md](docs/architecture.md) を参照。

## サンプル
`sample/` に、metaroom の部品だけで作ったサンプルの部屋を置いている。歩き回る処理、ダイアログ、トースト、言語の切り替えと、プラグインの見本（`sample/plugins/lamp`）を含む。GitHub Pages で配信している（https://kmmz532.github.io/metaroom/）。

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
