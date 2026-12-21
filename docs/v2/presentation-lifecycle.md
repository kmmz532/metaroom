# Client Presentation / Resource Lifecycle

## 現行の問題

モバイルPWAをバックグラウンドから復帰した後、ポータルやネームプレートの文字テクスチャが黒くなる報告がある。現行コードの多くはCanvas2Dに文字を描き、CanvasTextureを一度だけGPUへ転送している。復帰時にはシミュレーション時計の調整はあるが、描画資源の再検証・再生成は統一されていなかった。

実機での原因確定は未了。GPU上のテクスチャが失われる場合と、Canvas2Dの描画元が失われる場合を区別する。WebGL Context Lossの有無だけでは後者を検出できない。

現行の補修として、静的看板のCPU画素保持、動的CanvasのCPU側描画、再描画可能な掲示板のCanvas2D復元、復帰時の重複を除いた分割再転送、WebGL復元時の描画準備の再開を導入した。端末で計測して必要な経路に絞る。

## Client / Player の停止と破棄（現行実装）

- `app.stop()` は一時停止。Simulation ClockとRender Loopを停止するが、UI・Plugin・入力・Schedulerの予約は保持し、`app.start()` で再開できる。
- `app.dispose()` は最終終了。二重呼び出しを無害化し、Simulation / Render Loopを停止してActive XR Sessionの終了を要求した後、Radial MenuとDialogを閉じ、Playerの継続活動LeaseとArea Warmupを先に停止する。次にPluginをUnloadして依存処理を止め、その後Player、Render Scheduler、Frame UI、Dialog要素、Rendererを解放する。XR Sessionの終了自体は非同期。
- Playerの破棄はArea WarmupのGeneratorを中断し、入力・Pointer Lock・Pinch・Joystick・Keyboard Lock・写真モード・顔追跡・近接操作を解放する。Avatar Loaderは進行中の準備/読み込みの継続を抑止し、読み込みUIとAvatar資源を解放する。
- Plugin Hostの破棄は依存元から順にUnloadし、登録・Hook購読・Lease・予約を解放する。Unload中や非同期setup完了後に遅れて登録された解除可能な処理も、Pluginが既に終了中/Unload済みなら直ちに解除する。
- Render Schedulerの破棄は予約Timer・Lease・単発描画要求をすべて破棄する。通常の `stop()` ではこれらを保持する。

これはClient側の終了経路を追加した段階であり、すべてのPluginがGPU/CPU資源を正しく `onDispose` で解放することや、PWA復帰時の資源再生成が実機で確認済みという意味ではない。V2-07の実機検証・資源予算・復帰経路は継続課題とする。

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

音声・動画も表示と独立したLifecycleを持つ。Area/Session変更時のBGM・効果音・Media・字幕を停止/引継ぎする規則、ブラウザーの自動再生制限とAudioContextの中断・復帰、ユーザーの音量/ミュート、再接続・重複再生を扱う。再生不可でも論理状態やゲーム進行を壊さず、重要な音響情報には必要に応じて視覚的な代替を持たせる。

## 検証条件

- 静的看板、動的スコア、描画済みホワイトボード、隠れたエリアを含むWorldを準備する。
- Android/iOS PWA、通常タブ、WebGLの強制Context Loss、Canvas2Dの復元と複数回のバックグラウンド復帰を比較する。
- 画素・スクリーンショットで文字と動的状態の復元を確認する。論理状態、同期、カメラ、入力に副作用がないことを確認する。
- 音声の再開・停止、字幕、ミュートの維持、Area往復で音源が残留・重複しないことを確認する。
- 復帰後の最初の有効フレームまでの時間、最大フレーム時間、転送したTexture数・バイト、CPU/GPUメモリを計測する。

描画品質と資源予算の調査は [research/resource-adaptive-runtime.md](research/resource-adaptive-runtime.md) を参照。
