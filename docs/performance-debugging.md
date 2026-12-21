# パフォーマンス診断

MetaRoomのパフォーマンス診断は、最適化のための数字を並べるだけでなく、フレーム落ちが起きた時に「どの処理が・どの範囲で・どの資源に影響したか」を追跡できることを目的とする。

## 基本方針

- 計測はCore / Plugin / Render / GPU / Memoryの責務を混ぜない。
- 平均だけで判断せず、p50・p95・最大値と発生時刻を残す。
- 1フレーム内の計測は同じフレームに紐付ける。秒単位の集計だけで原因を推定しない。
- デバッグUIを閉じている通常時は軽量なヒッチ検出だけにし、詳細計測は明示的に有効化する。
- 計測値が取れない場合は0と偽装せず、未対応・未取得・計測対象外を区別する。
- 計測のために同期GPU readbackや強制GCを行わない。
- 診断ログにユーザー発言、秘密情報、通信payloadを含めない。

## 現在の計測

| 層 | 実装 | 記録 |
| --- | --- | --- |
| Frame | `src/performance-monitor.js` | interval / CPU / Render / GPU / Draw Calls / Triangles |
| Plugin | `context.measure` とPlugin HostのHook計測 | Pluginごとのフレーム内合計 |
| Hitch | `src/hitch-log.js` | フレーム間隔、処理時間、Programs / Texturesの増加、処理エラー |
| Long Tasks | `PerformanceObserver`（詳細計測中のみ） | 50ms以上のLong Taskの開始時刻と継続時間。非対応状態も記録 |
| Scene | `sceneStatistics()` | 可視Mesh、Triangles、Material、Light等 |
| GPU | `EXT_disjoint_timer_query_webgl2` | 対応時のみ非同期GPU時間 |

Pluginのp95・最大値は、Pluginが実際に処理したフレーム時間の合計を単位にする。Plugin Hookの単発最大値は `callMax` として分ける。これにより、1フレームに複数回呼ばれるHookの偏りと、単発の長い処理を混同しない。

`renderScopes` はCoreの `render:frame` 計測ラッパーを通過した回数であり、Three.jsのDraw Callsそのものではない。Draw Callsが0でもrenderScopesが正なら、描画経路は呼ばれたが実際の描画命令が記録されなかった可能性がある。renderScopesも0なら、計測対象の描画ラッパーを通らない描画経路、または描画自体がなかった可能性を調べる。

## Hitchの読み方

- `gap`: 前フレーム開始から今回のフレーム開始まで。OSスケジューリング、タブ休止、入力待ち等も含む。
- `work`: 今回のフレーム処理に同期的に費やした時間。
- `programs` / `textures`: 前回の計測フレームから増えた数。生成・コンパイルが停止の原因だと断定する値ではない。
- `error`: フレーム処理中に例外が発生した場合の名前とメッセージ。元の例外は記録後に再送出する。

`gap` が大きく `work` が小さい場合は、JavaScript処理以外の待ち時間やフレーム供給の停止を疑う。`work` も大きい場合は、Core / Plugin / Renderの内訳と同じ時刻のLong Taskを照合する。

## 次の段階

1. **計測の整合性**: Rendererの同一性、`renderer.info.autoReset`、複数Render Target、複数描画パスを確認し、Draw Calls / Trianglesが0になる条件を再現する。
2. **フレーム相関**: Hitch・Plugin・Core・Render・GPUの記録に共通のframe IDと単調時計の時刻を付ける。
3. **Long Tasks**: 実装済み。詳細計測が有効な間だけPerformanceObserverで50ms以上のLong Taskを記録する。API非対応・利用不可は明示する。
4. **Core区分**: update、visibility、area warmup、renderなど、実際に意味のある境界だけを計測する。細かすぎる計測で本来の負荷を増やさない。
5. **GPU**: GPU timer queryのsupported / pending / disjoint / unavailableを区別し、CPUフレームと対応付ける。
6. **Memory**: JS Heap、Texture/Geometryの数と推定容量、Resourceの増減を分ける。GPUメモリの推定を実測値として扱わない。
7. **再現シナリオ**: 起動、エリア遷移、アバター読込、AI Companion、マルチプレイ参加・切断、PWA復帰を同じ条件で比較する。

## 実装上の注意

- Long Tasks APIは長いタスクを検出するもので、関数単位のスタックやGC原因を直接示すものではない。
- ブラウザのHeap情報は実装依存。利用可能性と計測範囲を必ず併記する。
- GPU timer queryは非同期で結果が遅れて届く。disjointになった結果は破棄する。
- 診断ログは端末差・ブラウザ差・画面解像度・Pixel Ratio・Three.js版と一緒に保存する。
- 最適化は計測で律速箇所を特定してから行い、ポリゴン数やPlugin数だけを理由に削減しない。
