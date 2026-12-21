# Client Presentation / Resource Lifecycle

## 現行の問題

モバイルPWAをバックグラウンドから復帰した後、ポータルやネームプレートの文字テクスチャが黒くなる報告がある。現行コードの多くはCanvas2Dに文字を描き、CanvasTextureを一度だけGPUへ転送している。復帰時にはシミュレーション時計の調整はあるが、描画資源の再検証・再生成は統一されていなかった。

実機での原因確定は未了。GPU上のテクスチャが失われる場合と、Canvas2Dの描画元が失われる場合を区別する。WebGL Context Lossの有無だけでは後者を検出できない。

現行の補修として、静的看板のCPU画素保持、動的CanvasのCPU側描画、再描画可能な掲示板のCanvas2D復元、復帰時の重複を除いた分割再転送、WebGL復元時の描画準備の再開を導入した。端末で計測して必要な経路に絞る。

## リソースモデル（方針）

描画結果を論理状態の正本にしない。

| 層 | 例 | 復元方法 |
| --- | --- | --- |
| Logical State | 看板のテキスト、得点、落書き、発光色 | State / Snapshotから取得 |
| Asset Source | URL、Content Hash、CPU画素、生成関数とパラメータ | キャッシュ、再読込、再生成 |
| Presentation Resource | Three.js Texture、Material、Geometry、Shader、Render Target | GPU世代に応じて生成・再転送 |
| Presentation Instance | Object3D、Label、UI | 論理Object IDから再構築 |

静的な文字・模様は共有済みの画像、CPU画素、または再現可能な描画定義を持つ。動的な文字は現在の得点・名前などを正本とし、Canvasの画素だけを保持しない。白板はユーザーの描画データを別途保持する。Render Targetと動画は供給元から再描画・再接続し、静的画像と同じ扱いにしない。

## 状態遷移（候補）

- **Active → Suspended**：描画と非必須の仕事を停止、論理状態や未保存の操作を維持する。
- **Resume**：時計・入力状態を再初期化し、必要な描画資源を検証する。実際に失われた資源と通常復帰を区別し、無条件に全Worldを再ロードしない。
- **Context lost → Restoring**：GPU世代を更新し、古いProgram / Render Targetへの参照を破棄する。必要なTexture等を可視領域・重要度・予算で先に戻す。
- **Ready / Degraded**：復帰に時間がかかるときは代替表示と再試行を提供する。論理状態・参加Sessionを失わない。解放済みや更新されたObjectへの遅延処理は中止する。

GPU資源とCPUソースの寿命を個別管理し、参照の共有、メモリ圧迫、エリア切替、Pluginのdisposeを考慮する。PWAの視認性イベント、Canvas2D復元、WebGL復元をClient Presentationの一箇所に集約する。

## 検証条件

- 静的看板、動的スコア、描画済みホワイトボード、隠れたエリアを含むWorldを準備する。
- Android/iOS PWA、通常タブ、WebGLの強制Context Loss、Canvas2Dの復元と複数回のバックグラウンド復帰を比較する。
- 画素・スクリーンショットで文字と動的状態の復元を確認する。論理状態、同期、カメラ、入力に副作用がないことを確認する。
- 復帰後の最初の有効フレームまでの時間、最大フレーム時間、転送したTexture数・バイト、CPU/GPUメモリを計測する。

描画品質と資源予算の調査は [research/resource-adaptive-runtime.md](research/resource-adaptive-runtime.md) を参照。
