# Metaroom

![Metaroom のロビー](assets/screenshot.svg)

Webブラウザー上で動く3Dワールドを構築するためのライブラリ。ワールドやRoomを組み立て、プレイヤー・オブジェクト・プラグインを組み合わせて、用途に応じた仮想空間を作れる。

現在の実装はThree.jsを基盤としたWeb向けランタイム。複数のRoomをポータルで接続し、プラグインで機能を追加する。マルチプレイにはP2P通信を利用でき、参加者間の状態共有やロックにも対応する。

Metaroomが目指す方向や将来の設計案は [v2設計資料](docs/v2/README.md) を参照。設計資料にある機能がすべて現行実装済みという意味ではない。現在のコードの構成は [アーキテクチャ](docs/architecture.md)、拡張方法は [プラグインAPI](docs/plugin-api.md) に記載している。

## 制作者の入口

- はじめて作る場合: [はじめての部屋](docs/getting-started.md) — 約30分で部屋を1つ作る入門
- AIに作らせる場合: [AI向け制作ガイド](docs/ai-guide.md) — この1枚をAIに渡す
- ビルドなしで始める場合: [examples/script-tag](examples/script-tag/README.md) — HTMLをダブルクリックで開ける例
- npm版で始める場合: [examples/minimal-world](examples/minimal-world/README.md) — コピーして `npm install` で起動できる雛形

物・部屋・出入口の作り方は [プラグインAPI](docs/plugin-api.md)、画面なしの実行と拒否の理由は [World Runtime](docs/world-runtime.md) の「公開入口」に記載する。

## 主な機能

- **ワールド構築** — Object・Roomを登録し、ポータルでRoom間を接続
- **プレイヤー** — アバター表示、移動、着席、姿勢、エモート、視点切り替え、写真モード
- **入力** — キーボード・マウス、タッチ操作、ゲームコントローラー、WebXR
- **アバター** — VRM・GLB・FBX・PMXなどの読み込みと、表情・衣装などのカスタマイズ
- **マルチプレイ** — P2P接続、アバター・動作の同期、共有する物、画面共有
- **拡張** — Plugin API、Hook、Registry、Object Traitによる機能追加
- **ワールド間接続** — World Linkによる別のMetaroomワールドへの移動
- **描画負荷の調整** — 描画頻度・解像度の自動調整、Roomの事前準備

利用できる機能や組み合わせは、読み込むプラグインとワールド側の構成によって異なる。

## サンプル

[サンプルワールドを開く](https://kmmz.jp/metaroom/)

`sample/` に、ライブラリの機能を組み合わせた複数の部屋・展示・ゲームを収録している。歩行やアバターの読み込み、マルチプレイ、チャット、画面表示、AIの仲間 MetAI（[AI Companion](https://github.com/kmmz532/metaroom-extrapack/blob/main/src/plugins/ai-companion/README.md)、既定はオフ）などを試せる。

庭園には、ほかのワールドへの入口がある（地下鉄の階段を下りた先から [米田駅](https://kmmz.jp/station-meta/)、ホテルと旅館の扉の奥から [nighthotel](https://kmmz.jp/nighthotel/)）。一覧は [sample/world-gates.js](sample/world-gates.js) に置く。

ホテル、旅館、AIの仲間、驚きの表情は、公式のPluginGroupである [Metaroom Extrapack](https://github.com/kmmz532/metaroom-extrapack) に含まれ、Gitのサブモジュール `extrapack/` として読み込む。取得には `git clone --recurse-submodules`、取得済みの場合は `git submodule update --init` を使用する。変更は `extrapack/` 内でコミットしてpushした後、このリポジトリで `extrapack` の参照先をコミットする。

ビルドなしで使う場合は script タグ版（[docs/script-tag.md](docs/script-tag.md)）:

```html
<link rel="stylesheet" href="https://kmmz.jp/metaroom/metaroom.min.css">
<script src="https://kmmz.jp/metaroom/metaroom.min.js"></script>
<script>
  const app = Metaroom.createMetaroom({ title: 'my room' });
  Metaroom.createPlayer(app);
  app.start();
</script>
```

`metaroom.min.js` は既定プラグイン（chat・multiplayer 等）入りの全部入り版で、既定プラグインなしの軽い版は `metaroom-core.min.js`（[docs/script-tag.md](docs/script-tag.md)）。

デフォルトアバターは本体に含まれない。VRMのURLを直接指定するか、任意の別タグ `metaroom-default-avatars.min.js` を追加で読み込む（[docs/script-tag.md](docs/script-tag.md) の「アバター」）。

```sh
npm install
npm run sample        # 開発用サーバーで起動
npm run sample:build  # dist-sample/ にビルド
```

プラグインの実装例として `sample/plugins/lamp` を収録している（通常のサンプルでは読み込まない）。

## 開発資料

- [開発資料一覧](docs/README.md)
- [アーキテクチャ](docs/architecture.md) — 現行実装の構成と責務
- [プラグインAPI](docs/plugin-api.md) — Plugin Host、Hook、Registry、各プラグイン
- [Metaroom v2 設計資料](docs/v2/README.md) — 将来のRuntime・Object Model・拡張・配布の設計
- [現在地](docs/HANDOFF.md) — 作業状況と次の作業

```sh
npm run check       # lint とテスト
npm run test:watch  # テストを監視して再実行
node --import ./scripts/test-modules.mjs --test sample/test/garden-layout.test.mjs  # 個別テスト
```

## 標準アバター

標準アバターは `sample/avatars/` に置いている（CC0 1.0）。VRMを追加すると自動で選択肢に加わる。表示名と身長は `avatars.json` で指定する。

| ファイル | 名前 |
| --- | --- |
| `pixel.vrm` | ピクセル |
| `voxel.vrm` | ボクセル |
| `kernel.vrm` | カーネル |
| `shell.vrm` | シェル |

## 効果音

audioプラグインの既定の足音（`src/plugins/audio/assets/`）は、FreesoundのCC0素材から切り出し、長さと音量を調整したもの。UI用のクリック音（`click`）は生成した音。

| 音 | Freesoundの素材 |
| --- | --- |
| 足音（`footstep-1`〜`footstep-3`） | [Walking on Tile Floor.wav](https://freesound.org/people/Flem0527/sounds/630020/)（Flem0527） |
