# src ディレクトリ構成

## 依存の向き

`src/` は次の向きにだけ依存する。`test/public-exports.test.mjs` が、逆向きの依存とプラグイン同士の循環を検出する。

```text
入口（index.js、bundle*.js） → plugins/ → 本体（それ以外）
```

| 場所 | 責務 |
| --- | --- |
| `app.js` | 部品の組み立て、公開する `app`、終了処理 |
| `frame-loop.js`・`render-*.js` | 毎フレームの処理、描画の間引きと停止・再開 |
| `graphics-settings.js` | 映像の設定と設定画面の項目 |
| `plugins.js`・`plugin-*.js` | Plugin Host、Registry、Hooks、PluginGroup |
| `world/` | Room、Object、共有する物（`entity/`）、保存形式 |
| `physics/`・`interaction/` | 衝突、線分問い合わせ、操作できる距離と遮蔽 |
| `player/` | 自分のアバターの組み立て（`player.js`）、人とAIで共通の移動・着席、視点、入力 |
| `avatar/` | アバターの読み込み、姿勢、表情、受信した動きの再生、足音 |
| `multiplayer/` | 通信形式と受信値の検査。接続と画面は `plugins/multiplayer/` |
| `input/`・`ui/`・`pwa/`・`platform/`・`vite/` | 入力、画面の部品、ブラウザーの機能、ビルド |
| `plugins/` | 標準プラグイン。他のプラグインへの依存は一方向に限る |

## 公開する入口

- 正本は `package.json` の `exports` である。記載のないファイルは内部とし、移動や変更を自由に行う。
- `metaroom/…` のパスは公開名であり、ファイルを移動した場合も `exports` の参照先だけを変更して維持する。
- 追加は、外部で実際に必要になった場合に限る。sampleとscript版の `Metaroom.modules` も、公開した入口だけを使用する。

## 配置の判断

- 複数の利用者がある処理は、利用者ではなく発生元の領域に置く。
- ファイルの分割は、独立した入力と出力を持つ責務の単位で行う。行数だけを理由に分割しない。
- ファイルの移動とロジックの変更は、別のコミットに分ける。
