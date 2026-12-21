# Rendering — オンデマンド描画と部分更新

**状態: Animation Loopの停止・再開を実装し、既存Hookを安全側の互換規則で段階移行中。** `src/render-loop.js` が `renderer.setAnimationLoop()` の開始・停止・再開を管理する。描画要求・継続Lease・活動中Hookがなくなると次のフレーム後にループを停止し、`invalidate()`・Lease取得・入力・復帰イベントで再開する。`active` を指定していない旧Hookは互換性のため活動中とみなし、全利用箇所の移行が終わるまでは停止効果が限定される。

## 設定画面との関係

設定画面の **「映像」→「アイドルをオフにする」** は、`disable-render-idle` に保存されるベンチマーク・開発向け設定であり、操作がないときも既存の描画ペーサーによる間引きを無効にする。これは「オンデマンド描画を有効にする」設定ではない。

現在はオンデマンド停止を実装した段階で、通常動作では静止時にAnimation Loopを停止する。設定の「映像」→「アイドルをオフにする」（`disable-render-idle`）はベンチマーク向けの常時描画上書きとして残し、オンデマンド停止そのもののON/OFF設定とは区別する。旧Hookの未移行箇所が残る間は、そのHookがループ停止を妨げる。

## 目的

画面に変化がないときは描画フレームを実行しない。入力、ネットワーク受信、アニメーション、オブジェクト変更など、画面を更新する理由があるときだけ描画する。

「入力がない」ことを「描画が不要」と同一視しない。他プレイヤー、物理オブジェクト、アバター表情、環境アニメーション、UIなどが変化していれば描画は必要。

優先順位は次のとおり。

1. 不要なフレーム処理とGPU描画を止める。
2. 描画が必要な間は滑らかさを保つ。
3. 描画以外のSimulation・Network処理を描画周期から切り離す。
4. その後、効果が測定できる範囲で部分更新・キャッシュを検討する。

## 現行実装で確認したこと

- `src/app.js` は `createRenderLoop()` を通じて `renderer.setAnimationLoop()` を制御する。`createRenderPacer()` は稼働中のフレームレート調整を担当し、`createRenderLoop()` は完全な停止・再開を担当する。
- 描画対象フレームでは `update(dt)`、`frame` Hook、`render:frame` を実行する。`frame`・`player:before-update`・`player:update`・`player:render` のHookは `active()` で継続要否を明示できる。省略された旧Hookは安全のため継続扱いとなる。
- `src/simulation-clock.js` は描画とは別のタイマーで `simulation:tick` を発火する。Multiplayer PluginはこのHookでネットワーク更新を行う。
- Multiplayerの受信状態は `multiplayer:state-received` でPresentationへ通知し、`invalidate()` で次の描画を要求する。Remoteの再生バッファに補間対象が残る間に加え、Avatarの時間依存更新が続く間は `remote-presentation` Leaseを保持し、活動が止まると解放する。Network更新は引き続き `simulation:tick` で独立している。RemoteのPresentation時計は描画dtではなく単調時計でも進められるため、停止後の起床時にエモート/まばたきの時刻が遅れない。
- `AvatarController.update()` はボーン/Transform、Morph Weight、Material opacityの実際の変化を前回フレームと比較し、揺れもの・表情のフェードなどが落ち着くまで活動中と判断する。再生中のエモート、不安時の視線、速度が設定されたMToon UVアニメーションも明示的な継続理由に含める。Avatar LODが更新を間引く間は最後の活動状態を保持し、非表示になったAvatarはLeaseを持たない。
- 時刻に依存する見た目の更新には共通の `scheduleAt(time, reason)` / `scheduleIn(delay, reason)` を使う。まばたきは最初の利用例で、既存の決定的サンプラーを唯一の正本として次の開始時刻に予約し、ローカル/Remoteとも同じSchedulerから1回描画を起こす。動き始めた後は必要な間だけ既存のPresentation Leaseを保持する。
- `src/player/player.js` の更新は移動・姿勢・カメラなどをまとめている。移動・ジャンプ中は `local-player-movement` Leaseを保持し、入力終了後の最終更新でLeaseを解放する。停止中の入力はイベントから再開する。
- 既存Pluginには `frame` Hookで時間経過やアニメーションを進めるものがある。例: ball、portal-gate、garden、Which Shojiなど。
- `render:frame` は鏡、画面全体のShader、準備中の描画抑止などを包む。通常描画と別経路の描画（撮影、RenderTarget、Shader warmup等）を調査せずに止めてはならない。

## Visibility / Cullingの現状

現在の実装には、次の可視性最適化がある。

- **Frustum Culling**: Three.jsの通常の視錐台カリングに加え、`src/avatar/avatar-lod.js` がRemote AvatarのBounds SphereをカメラFrustumと判定する。画角外のアバターは姿勢更新を毎秒4回まで下げ、SkinnedMeshにはBoundsを設定して通常描画時のFrustum Cullingを有効にする。
- **Distance / Avatar LOD**: 画面上の大きさと距離に応じて、遠いRemote AvatarのPose・表情・揺れものの更新頻度を下げる。これはオブジェクト自体が遮蔽物の後ろにあるかを調べるものではない。
- **Area Visibility**: `src/world/areas.js` が現在のAreaと移動先Area以外のGroupを既定で非表示にする。これはワールドをArea単位で切り替える仕組みである。
- **Screen専用の遮蔽マスク**: `src/plugins/screen/index.js` と `src/plugins/screen/visibility.js` はFramebufferを低解像度で読み、3D Screenの前にある不透明物でHTML/iframeの表示領域をクリップする。これはScreenの見た目を正しく重ねるための処理であり、一般のScene Meshを描画スキップするものではない。

**一般的なScene Object向けOcclusion Cullingは未実装。** 壁や大きなオブジェクトに完全に隠れているMeshを判定して、Draw Callや描画処理そのものを省く仕組みはまだない。Frustum Culling・Distance LOD・Area Visibility・Screenの遮蔽マスクを、汎用Occlusion Cullingとして扱わない。

今後導入する場合も、まずArea/Portalなど構造が分かっている単位のCPU側可視性判定を候補にし、必要なSceneだけで比較する。GPU Occlusion QueryやFramebuffer readbackは非同期遅延・同期コスト・モバイルGPU差を測定してから判断する。オンデマンドレンダリングとは別の最適化として評価する。


## Frame consumerの初期棚卸し

GitHub上の登録箇所を検索し、少なくとも次の利用を確認した。これは移行対象の初期リストであり、動的登録や別名Hook、直接Animation Loopを含む完全な保証ではない。移行前に再検索して差分を確認する。

| 区分 | 確認したconsumer | 初期判断 |
| --- | --- | --- |
| Core Plugin | `ball`、`daylight`、`gamepad`、`screen`、`video-player`、`vr`、`debug` | `daylight` は `simulation:tick` へ移行済みで、状態が変わったときだけinvalidateする。`gamepad` は接続中だけ継続描画Leaseを保持し、接続/切断イベントで再評価する。ほかは機能ごとにSimulation/Network・Presentation・UIを分ける。VRはXRのAnimation Loopを維持する。 |
| Sample Plugin / Room | `portal-gate`、`Which Shoji`、`member-board`、`ai-companion`、Garden、Fambia Factory、AI Test Roomの各展示/ゲーム | 非表示Areaで処理を止めるだけでは不十分。表示中の動作・ゲーム進行・音声/ネットワークを個別に分類する。 |
| Player関連Hook | `player:update`、`player:before-update`、`player:render` | Player本体のupdateを一括停止しない。`src/plugins/multiplayer/local-player.js` は `player:update` から `multiplayer.update(dt)` を呼び、`ai-companion` やGardenの動作も同Hookを使う。カメラ/姿勢/補間/描画前処理と、送信・ゲーム進行を分ける。 |
| 描画Pipeline | `render:frame` filters、鏡・Shader・Screen | 画面描画だけでなくRenderTarget等の独立描画もあるため、通常Frameの停止条件と分離する。 |

また、Core内にも独立した `requestAnimationFrame` 利用がある。確認例は `src/ui/radial-hold.js`、`src/ui/side-dialog.js`、`src/avatar/face-tracking.js`、`src/offscreen-image.js`、`src/ui/loading-panel.js`、`src/debug.js`。Sample側にも `sample/plugins/night-hotel/index.js` の独自アニメーションループがある。これらはアプリの `renderer.setAnimationLoop` を止めても別に動くため、用途を調べず一律に置き換えない。

特に `frame` Hookには表示用Animationだけでなくゲーム内Clockや物体挙動も混ざっている。単純にHook全体を停止するのではなく、各consumerの更新責務と停止条件を分ける必要がある。

## 基本モデル

描画のスケジューラーは「描画要求」と「継続描画の理由」を管理する。

- **invalidate**: 状態が変わったので、少なくとも1回描画する。
- **continuous activity**: 移動・補間・アニメーションなど、次のフレームでも状態が変わる間だけ描画を継続する。
- **idle**: 描画要求も継続活動もない。Animation Loopを停止し、次の要求を待つ。
- **force continuous**: 開発・ベンチマーク用。通常のアイドル停止を無効にする。ユーザー指定FPSやXRなど別の制約は別途尊重する。

内部状態管理は `src/render-scheduler.js` に置き、利用側には `app.invalidate()` / `app.keepRendering(reason)` と Plugin context の同名APIを公開する。

```js
const scheduler = createRenderScheduler();
scheduler.invalidate(); // 1回分の描画要求。連続要求はまとめる

const release = scheduler.keepRendering('avatar-animation');
// アニメーション終了・キャンセル・Plugin unload時に解放
release();
```

`consume()` は1回分の要求だけを消費し、Leaseが残っていれば `needsFrame` はtrueのままになる。`activeReasons` と `activeLeaseCount` は診断用。単体テストは `test/render-scheduler.test.mjs` に置く。Schedulerの状態はアプリとPlugin contextから利用できる。描画ループ自体の停止・再起動はまだ制御しない。

継続理由は解放関数を返すLease方式とする。二重解放に安全で、Plugin contextから取得したLeaseはPlugin unload時に解放する。理由文字列はデバッグ表示用であり、正しさの判定には使わない。Leaseの解放漏れを調べられる診断を用意する。

APIの配置はアプリ/Plugin contextに限定する。個々のObjectに汎用ComponentやInterfaceを一律追加しない。実際に必要なRuntime/Plugin consumerを確認してから契約を決める。

### 現在の接続範囲

- `app.invalidate()` / Plugin contextの `invalidate()` は描画要求を記録し、Render Pacerのアイドル時計をリセットする。複数回の要求はScheduler内で統合される。
- `keepRendering(reason)` はLeaseを取得し、Leaseが1つ以上ある間はRender Pacerのアイドル間引きを無効にする。Plugin contextから取得したLeaseはunload時に解放する。
- `scheduleAt(time, reason)` / `scheduleIn(delay, reason)` は単調時計（`performance.now()`）に基づく一回限りの描画要求を予約し、取消関数を返す。期限到来時にSchedulerが `invalidate()` を行う。Plugin contextからの予約はunload時に自動取消され、発火済み予約の管理エントリは次の登録時に掃除する。
- MultiplayerのRemote補間・Avatar Presentationは受信時にinvalidateし、補間または時間依存の見た目が変化している間だけLeaseを保持する。Plugin unload時にもLeaseを解放する。
- `src/render-loop.js` は要求・Lease・活動中Hookを調べ、不要ならAnimation Loopを停止する。`invalidate()` / 時刻指定予約 / Lease取得は停止中のLoopを再開する。タブ表示復帰、WebGL Context復帰、XR session開始/終了も再評価する。Simulation ClockとNetwork更新は引き続き描画Loopから独立する。XR中はXR側のAnimation Loopを維持する。

## 処理の分離

少なくとも次の責務を分ける。

| 処理 | 役割 | 描画停止中 |
| --- | --- | --- |
| Simulation | ゲーム進行、物理、ゲーム内Clock | 要件に応じて継続。描画と同じFPSにしない |
| Network | 送受信、Timeout、State受信 | 継続。受信状態が表示に影響すればinvalidate |
| Presentation update | 受信したRemote Stateの補間、Avatar Pose、カメラ、表示用Animation | 活動中だけフレームを要求。静止後は停止 |
| Rendering | Scene、Shadow、Mirror、Post Processingを画面へ反映 | invalidateまたは継続活動があるときだけ実行 |

Simulation/NetworkのタイマーがブラウザーやOSにより遅延・停止される可能性は残る。描画スケジューラーはバックグラウンド実行を保証する仕組みではない。

## 移行方針

既存の `frame` Hookをいきなり停止しない。Hook consumerを分類し、次のいずれかへ移す。

1. Simulation/Networkの更新なら `simulation:tick` 等へ移す。
2. 状態変更時だけ必要ならイベントから `invalidate` する。
3. 毎フレーム進行するアニメーションなら、開始時に継続描画Leaseを取得し、終了・キャンセル・Plugin unload時に解放する。
4. プレイヤー移動・カメラ補間・Remote補間などは、停止条件と再開条件を明示する。
5. 毎フレーム実行が本当に必要な既存拡張は、移行期間中の互換経路として扱い、暗黙に永久稼働させない。

すべての既存consumerと別描画経路を確認するまで、オンデマンド停止を既定に切り替えない。移行中は従来の連続描画モードを保持し、機能単位で比較できるようにする。

## 標準設定とユーザー設定

オンデマンド描画と部分更新は、どちらも最終的な標準設定を **有効** とする。ただし、実装移行・回帰試験が完了するまでは既存動作を維持し、未完成の機能を先行して有効化しない。

| 設定 | 標準値 | 無効にした場合 |
| --- | --- | --- |
| オンデマンドレンダリング | オン | 従来の連続描画へ切り替える。描画以外のSimulation/Networkの周期は変えない |
| 部分更新・部分描画の最適化 | オン | 部分更新用キャッシュや局所描画経路を使わず、対応箇所も通常の全体描画へ戻す |

2つの設定は独立させる。オンデマンドを無効にしても部分更新は利用でき、部分更新を無効にしてもオンデマンド描画は利用できる。設定名は利用者に実装方式を意識させすぎない表現にする（例:「描画を最適化」「部分更新を使う」）。

部分更新は対応可能な経路だけで適用する。対応条件を満たさないScene・カメラ移動・RenderTarget・XR等では自動的に通常描画へ戻す。ユーザー設定がオンでも、すべてのフレームが部分描画になることを保証しない。描画結果の正しさを優先し、無効化条件が不明な場合は全体描画を選ぶ。

ベンチマーク用の「アイドル時も描画する」設定はオンデマンド設定の反対側にある開発向け上書きとして残す。通常ユーザー向けの標準設定ではなく、オンデマンドが無効なら実質的に影響しない。既存の「アイドルをオフにする」設定との名称・意味の整合性を実装時に確認し、同じ意味の設定を二重に作らない。

## 部分更新について

「部分更新」は別の最適化として扱い、オンデマンド化と混同しない。

### 現実的な候補

- **オブジェクト更新の局所化**: 変化したObjectのTransform、Pose、Geometry等だけを更新する。これは導入価値が高い。ただし最終画面のScene描画が不要になるわけではない。
- **RenderTarget/テクスチャキャッシュ**: 静的な背景や独立した表示を一度描いて再利用する。カメラ・ライト・素材・可視性などの無効化条件が必要。
- **Scissorによる領域制限**: 指定矩形のピクセル書き込みを制限できる。ただし通常の3Dシーンのオブジェクト探索・Draw Call・深度関係を自動で差分化しない。残りの画面を正しく保持する仕組みも必要。
- **静的チャンク/領域のキャッシュ**: 遠景や独立した背景など、視点・照明・遮蔽の条件が安定した場所で比較する。

### 注意点

3Dカメラが動くと画面全体の投影・遮蔽が変わるため、通常は画面全体を描き直す必要がある。オブジェクトが動く場合も、その背後に現れる面、影、反射、透明物、ポストプロセスへ影響する。鏡Pluginや画面全体のShaderを使うMetaRoomでは、単純なDirty Rectangle方式を全Sceneに適用しない。

部分更新の採用は、静的背景など限定した用途でPrototypeを作り、GPU時間・CPU時間・メモリ・画質の比較で判断する。RenderTargetの追加がメモリと帯域を増やす場合は採用しない。

## 段階的な実装と受入条件

1. **棚卸し**: `frame`、`player:update`、`player:before-update`、`player:render`、`render:frame`、独自Animation Loop、撮影・鏡・RenderTargetの全consumerを列挙。各処理の停止可能条件と再開イベントを記録する。
2. **Scheduler単体**: invalidateの重複統合、Lease取得/解放、二重解放、停止中の再要求、stop/unload、XR/visibilitychangeをテストする。
3. **局所移行**: 静的UI・設定変更など安全な経路から移す。既存Pluginの毎フレーム依存を明示的に移行する。
4. **Player/Remote**: 入力中、慣性移動、カメラ移動、表情/まばたき、Remote補間の開始・終了を確認する。
5. **既定化**: すべての必要経路が移行し、停止・再開・Context復帰・XR・撮影の試験が通った後にオンデマンドを既定にする。
6. **部分更新の実験**: 独立した静的領域で比較し、効果がある場合だけ限定採用する。

受入条件:

- 完全に静止したSceneでは、一定時間後にAnimation Loopと描画・Presentation updateが停止する。
- 自分の入力、Remote State受信、アニメーション開始、UI変更、Asset/Texture準備完了で必要な描画が再開する。
- アニメーション終了後にLeaseが解放され、描画が再び停止する。
- Network/Simulationは描画停止に引きずられない。
- Plugin unload、Scene切替、Context Loss/Restore、ページ表示復帰でLeaseや要求が残留・消失しない。
- XR、写真撮影、鏡、Shader warmup、RenderTarget経由の描画を壊さない。
- 通常描画・連続描画の両モードで既存機能と画質を維持する。
- 省電力効果はFPS表示だけで判断せず、CPU時間、GPU時間、Wakeup頻度、消費電力/端末発熱を実機で比較する。

## 参考資料

- [Three.js: Rendering on Demand](https://threejs.org/manual/pages/rendering-on-demand.html) — 変更時の描画要求、要求の重複統合、Damping中の継続描画。
- [Three.js: WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html) — setAnimationLoop、RenderTarget、Scissor、Viewport。
- [Three.js: Cameras](https://threejs.org/manual/pages/cameras.html) — Scissor/Viewportを使った複数領域描画の例。

これらは実装パターンの参考であり、MetaRoomのPlugin/Playerライフサイクルにそのまま適用できることを意味しない。

### 共通の時刻指定Wakeup

`src/render-scheduler.js` が `scheduleAt(time, reason)` / `scheduleIn(delay, reason)` を提供する。時刻は `performance.now()` と同じ単調時計を使い、予約時に取消関数を返す。期限到来時は一度だけ `invalidate()` する。Plugin context経由の予約はPlugin unload時に自動取消する。発火済みの解除ハンドルは次の登録時に管理リストから除くため、定期予約でも終了済みの登録が蓄積しない。

まばたきはこの共通機構の最初の利用例である。`src/avatar/blink-schedule.js` は既存の `sampleAutoBlink()` を再利用して次の開始時刻を求め、乱数・周期・閉じる/開くカーブを二重実装しない。AvatarControllerは開始時刻をキャッシュし、ローカルAvatarは `app.scheduleAt()`、Remote AvatarはPlugin contextの `scheduleAt()` を使う。まばたきが始まった後は、Morph/Transformの変化を共通の活動判定で検出し、ローカルは `local-presentation`、Remoteは `remote-presentation` Leaseを必要な間だけ保持する。ローカルのMToon UVアニメーションもモデル側のMaterialから検出する。

Remote Characterは通常のAI/手動シミュレーションとの互換性を保つため、従来の `follow(dt)` を維持する。Multiplayerだけが `follow(dt, true)` を使い、実時間の経過に追従する。これにより、描画フレームが止まっている間もRemoteの補間/動作時刻を進められる。
