# metaroom

ブラウザーで動く3Dの部屋を作るための土台。アバターで部屋を歩き回り、ほかの参加者と同じ部屋に入れる。

部屋の形状は「ワールド」、部屋の中の仕掛け（家具の移動、ブラウザーを表示するモニター、チャット、エモートなど）は「プラグイン」として、利用する側が渡す。構成は [docs/architecture.md](docs/architecture.md) を参照。

電研部室ウォークスルー（clubroom-walkthrough）から切り出して作成している。移行の途中のため、API は変わる。

## 開発

```sh
npm install
npm test
npm run lint
```
