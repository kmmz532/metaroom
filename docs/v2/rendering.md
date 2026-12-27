# Rendering — オンデマンド描画と部分更新

**状態: Animation Loopの停止・再開を実装済み。** `src/render-loop.js` が `renderer.setAnimationLoop()` の開始・停止・再開を管理し、描画要求・継続Lease・活動中Hookがなくなると次のフレーム後に停止する。`active` 未指定の旧Hookは互換性のため常時活動扱いとなる。Sampleの共有展示ポーリングは `simulation:tick` へ分離済み。表示中のPortal Gate、噴水、展示物など実際に動く環境アニメーションはLoopを継続する。Debug表示の `hooks` 欄とコピー用ログの `[render]` 行で、継続理由となっているHookのカテゴリ・Plugin所有者・旧形式（`active` 未指定）かどうかを確認できる。詳細JSONにはLoop状態、単発要求、Lease、予約、活動中Hookの構造化情報を含める。実機での静止停止・再開・省電力検証は継続する。

## 設定画面との関係

設定画面の **「映像」→「オンデマンドレンダリング」** で切り替える。既定はオンで、描画要求・継続中のアニメーションなどがないときはAnimation Loopを停止する。オフにするとアイドル時も連続描画し、ベンチマークや開発時に比較できる。設定は `on-demand-rendering` に保存する。ページ非表示中やWebGL Context喪失中は、オフでもLoopを停止する。

## 目的

画面に変化がないときは描画フレームを実行しない。入力、ネットワーク受信、アニメーション、オブジェクト変更など、画面を更新する理由があるときだけ描画する。

「入力がない」ことを「描画が不要」と同一視しない。他プレイヤー、物理オブジェクト、アバター表情、環境アニメーション、UIなどが変化していれば描画は必要。

優先順位は次のとおり。

1. 不要なフレーム処理とGPU描画を止める。
2. 描画が必要な間は滑らかさを保つ。
3. 描画以外のSimulation・Network処理を描画周期から切り離す。
4. その後、効果が測定できる範囲で部分更新・キャッシュを検討する。

## 現行実装で確認したこと

- `src/frame-loop.js` は `createRenderLoop()` を通じて `renderer.setAnimationLoop()` を制御する。`createRenderPacer()` は稼働中のフレームレート調整を担当し、`createRenderLoop()` は完全な停止・再開を担当する。
- 描画対象フレームでは `update(dt)`、`frame` Hook、`render:frame` を実行する。`frame`・`player:before-update`・`player:update`・`player:render` のHookは `active()` で継続要否を明示できる。省略された旧Hookは安全のため継続扱いとなる。
- `src/simulation-clock.js` は描画とは別のタイマーで `simulation:tick` を発火する。Multiplayer Pluginのネットワーク更新に加え、Gamepad Pluginの入力ポーリングもこのHookで行う。ゲームパッドが接続されているだけでは描画Leaseを保持せず、スティック入力がある間だけ `gamepad-input` Leaseで描画を継続する。
- `extrapack/src/plugins/which-shoji/index.js` は、プレイ中・ドア遷移中・失敗演出中など、実際に更新が必要な間だけフレームHookを活動状態にする。部屋にいるだけでLoopを維持しない。
- Multiplayerの受信状態は `multiplayer:state-received` でPresentationへ通知し、`invalidate()` で次の描画を要求する。Remoteの再生バッファに補間対象が残る間に加え、Avatarの時間依存更新が続く間は `remote-presentation` Leaseを保持し、活動が止まると解放する。Network更新は引き続き `simulation:tick` で独立している。RemoteのPresentation時計は描画dtではなく単調時計でも進められるため、停止後の起床時にエモート/まばたきの時刻が遅れない。
- `AvatarController.update()` はボーン/Transform、Morph Weight、Material opacityの実際の変化を前回フレームと比較し、揺れもの・表情のフェードなどが落ち着くまで活動中と判断する。再生中のエモート、不安時の視線、速度が設定されたMToon UVアニメーションも明示的な継続理由に含める。Avatar LODが更新を間引く間は最後の活動状態を保持し、非表示になったAvatarはLeaseを持たない。
- 時刻に依存する見た目の更新には共通の `scheduleAt(time, reason)` / `scheduleIn(delay, reason)` を使う。まばたきは最初の利用例で、既存の決定的サンプラーを唯一の正本として次の開始時刻に予約し、ローカル/Remoteとも同じSchedulerから1回描画を起こす。動き始めた後は必要な間だけ既存のPresentation Leaseを保持する。
- `src/player/player.js` の更新は移動・姿勢・カメラなどをまとめている。移動・ジャンプ・着席遷移・姿勢Blendの変化・写真モードのカメラ移動・手持ちAim入力が続く間は `local-player-movement` Leaseを保持し、落ち着いた最終更新で解放する。停止中の入力はイベントから再開する。
- Core / Sampleの既知のフレームHookには `active()` 判定を追加した。例: Ballは物理・保持・遠隔追従中、Portal Gateは表示中、GardenやAI Test Roomの展示は該当Room表示中、Fambia Factoryは搬送物または機械の稼働中、Video Playerは表示中の再生中だけ描画を継続する。Video Playerの非表示画面の後始末・共有状態同期・Follower同期は `simulation:tick` に分離し、これらの管理処理だけで描画を継続させない。
- `sample/rooms/ai-test-room/shared-exhibits.js` の共有接続・Endpoint監視は `frame` ではなく `simulation:tick` で行い、通信状態のポーリングだけでAnimation Loopが継続しないようにする。受信イベント・操作結果を反映した後は `invalidate()` で必要な1フレームだけ再開する。
- `render:frame` は鏡、画面全体のShader、準備中の描画抑止などを包む。通常描画と別経路の描画（撮影、RenderTarget、Shader warmup等）を調査せずに止めてはならない。

## 例外経路の回帰試験

`npm run sample:recovery -- [ビルド先] [部屋...]` は、サンプルの本番ビルドをChromeで開き、次を確認する。CIでは `sample-pages.yml` の `inspect (recovery)` が実行する。既定の対象は庭園、ロビー、Night Hotelである。

- **Contextの喪失と復帰（2回）**: 喪失中は描画せず、写真も保存しない。復帰後は操作なしで描画を再開し、画面、描画を続ける処理、描画回数の計測が元に戻る。
- **撮影**: 写真の大きさが画面と一致し、内容が写っている。撮影後の画面が元に戻る。
- **VR（模擬の機器）**: 描画の停止中に開始しても、VRの1フレームにつき1回だけ描画する。ページが隠れても描画を続ける。開始時の向きを保ち、自分のアバターを隠す。VRの間に画面の大きさが変わっても、終了後の解像度、画角、視点、画面が正しい。

three.jsはContextの復帰時に `renderer.info` を作り直し、作成済みのシェーダーを失う。`renderer.info` は控えずに毎回読み、シェーダーの準備状況を記録する処理は復帰時に記録を消す。

`npm run sample:vr -- [--shots=画像の保存先] [ビルド先] [部屋...]` は、模擬のコントローラーで、円形のメニューの選択、ダイアログのボタン・スライダー・スクロール、移動と回転、手の位置、Night Hotelの持ち物欄と懐中電灯の向きを確認する。CIでは `inspect (vr)` が実行する。

VRの間、`renderer.xr` の両目のカメラは `matrixWorldAutoUpdate` を `false` にする。three.jsの両目のカメラは親を持たないため、`onBeforeRender` などで `getWorldPosition` を呼ぶと位置が原点に戻り、以降の物が原点から見た絵になる。

ヘッドセットでの見え方と操作、スマートフォンでのContextの喪失は、実機で確認する。

## Visibility / Cullingの現状

現在の実装には、次の可視性最適化がある。

- **Frustum Culling**: Three.jsの通常の視錐台カリングに加え、`src/avatar/avatar-lod.js` がRemote AvatarのBounds SphereをカメラFrustumと判定する。画角外のアバターは姿勢更新を毎秒4回まで下げ、SkinnedMeshにはBoundsを設定して通常描画時のFrustum Cullingを有効にする。
- **Distance / Avatar LOD**: 画面上の大きさと距離に応じて、遠いRemote AvatarのPose・表情・揺れものの更新頻度を下げる。これはオブジェクト自体が遮蔽物の後ろにあるかを調べるものではない。
- **Room Visibility**: `src/world/areas.js` が現在のRoomと移動先Room以外のGroupを既定で非表示にする。これはワールドをRoom単位で切り替える仕組みである。
- **Screen専用の遮蔽マスク**: `src/plugins/screen/index.js` と `src/plugins/screen/visibility.js` はFramebufferを低解像度で読み、3D Screenの前にある不透明物でHTML/iframeの表示領域をクリップする。これはScreenの見た目を正しく重ねるための処理であり、一般のScene Meshを描画スキップするものではない。

**一般的なScene Object向けOcclusion Cullingは未実装。** 壁や大きなオブジェクトに完全に隠れているMeshを判定して、Draw Callや描画処理そのものを省く仕組みはまだない。Frustum Culling・Distance LOD・Room Visibility・Screenの遮蔽マスクを、汎用Occlusion Cullingとして扱わない。

今後導入する場合も、まずRoom/Portalなど構造が分かっている単位のCPU側可視性判定を候補にし、必要なSceneだけで比較する。GPU Occlusion QueryやFramebuffer readbackは非同期遅延・同期コスト・モバイルGPU差を測定してから判断する。オンデマンドレンダリングとは別の最適化として評価する。


## Frame consumerの初期棚卸し

GitHub上の登録箇所を検索し、既知の実行時consumerに活動判定を追加した。これは現時点の棚卸しであり、動的登録・外部Plugin・将来追加されるHookを含む完全な保証ではない。未指定Hookは互換性のため継続扱いにする。

| 区分 | 確認したconsumer | 初期判断 |
| --- | --- | --- |
| Core Plugin | `ball`、`daylight`、`gamepad`、`screen`、`video-player`、`vr`、`debug` | Ballは活動中だけ、Gamepadは接続中だけLeaseを保持。Screenは描画要求があったフレームで位置を更新。Video Playerは表示中の再生時だけ継続。VRはXR中だけ継続。Debug表示は `simulation:tick` でDOMだけ更新し、Loopを維持しない。Daylightも `simulation:tick` で進める。 |
| Sample Plugin / Room | `portal-gate`、`Which Shoji`、`member-board`、`ai-companion`、Garden、Fambia Factory、AI Test Room | Member Boardは `simulation:tick` でDOM表示だけを更新。Room可視性や再生・遷移・ゲーム状態に応じて継続判定を追加。非表示中も必要なAI・ホストゲーム時計・運搬物更新はSimulationや明示条件で継続する。AI Test Roomは展示ごとに活動条件を分け、振り子・Peg Dropの玉/フラッシュは動作中だけ継続し、Weather Dome・科学展示・Globe Browser・Dream Aquarium・Tidal Orrery・Modular Sandboxの主要な環境演出は近接時だけ継続する。Meteor Strikeは待機演出を近接時に限定し、対戦中の時計・AI手番は維持する。ゲーム進行や共有処理が混在するCasino・Network Lab・Flock Lanternは従来の活動条件を維持する。共有状態の監視は `simulation:tick` に分離済み。 |
| Player関連Hook | `player:update`、`player:before-update`、`player:render` | ローカル移動・姿勢遷移はPlayer側Leaseで保護。Remote補間は専用Lease。AI Companionは表示中だけ描画Hookで更新し、画面外の必要な状態進行は `simulation:tick` へ分離。 |
| 描画Pipeline | `render:frame` filters、鏡・Shader・Screen | 画面描画だけでなくRenderTarget等の独立描画もあるため、通常Frameの停止条件と分離する。 |

AI Test Roomの環境演出には、ローカルプレイヤーのXZ位置を使う共通 `isNearby(position, radius = 12)` 判定を追加した。Weather Dome、科学展示の定常波・ハーモノグラフ・エイリアシング車輪・共鳴彫刻、Globe Browser、Dream Aquarium、Tidal Orrery、Modular Sandboxは、該当展示から12m以内にいる間だけFrame Hookを活動状態にする。Meteor Strikeは待機中の彗星演出だけ近接時に動かし、対戦中の時計・AI手番・ホスト処理は従来どおり進める。プレイヤーが近づく/離れる際は通常のPlayer描画更新で活動条件が再評価される。ローカルPlayerが渡されないプレビュー等では従来動作を維持する。Casino、Network Lab、Flock Lanternなど、Frame Hookにゲーム進行・共有処理・複数の一時演出が混在する展示は今回の近接停止対象に含めていない。AI Test Roomの追加棚卸しでは、静的な操作パネルや操作で形状/色だけが変わる展示はイベント反映後の `invalidate()` で足り、独立した常時Frame Hookを必要としないことを確認した。振り子は減衰して停止するまで、Peg Dropは玉・フラッシュ・AIの手番待ちがある間だけ継続する。近接停止の対象にしていないNetwork LabのLED/パケット/契約シミュレーションやCasino・Flock Lanternなどは、展示表現とゲーム進行/共有処理が同じFrame Hookに混在している。これらは単純に止めるとゲーム進行や同期に影響するため、Simulationと表示更新を分離してから個別に近接条件を追加する。静止時にLoopを止めたい場合は、各展示に「一時停止」または「訪問者が近くにいる間だけ動く」仕様を別途定義してから変更する。

また、Core内にも独立した `requestAnimationFrame` 利用がある。確認例は `src/ui/radial-hold.js`、`src/ui/side-dialog.js`、`src/avatar/face-tracking.js`、`src/offscreen-image.js`、`src/ui/loading-panel.js`、`src/debug.js`。Sample側にも `extrapack/src/plugins/night-hotel/index.js` の独自アニメーションループがある。これらはアプリの `renderer.setAnimationLoop` を止めても別に動くため、用途を調べず一律に置き換えない。

特に `frame` Hookには表示用Animationだけでなくゲーム内Clockや物体挙動も混ざる。活動判定は描画継続の可否だけを決め、Hook自体の実行は従来どおり描画フレーム内で行う。Simulation/Networkを描画停止で止めないこと、未指定Hookを安全側に扱うことを互換条件とする。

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

`consume()` は1回分の要求だけを消費し、Leaseが残っていれば `needsFrame` はtrueのままになる。`src/render-loop.js` はLoop開始・停止・再開だけを担当し、Schedulerとは責務を分ける。単体テストは `test/render-scheduler.test.mjs` と `test/render-loop.test.mjs` に置く。

継続理由は解放関数を返すLease方式とする。二重解放に安全で、Plugin contextから取得したLeaseはPlugin unload時に解放する。理由文字列はデバッグ表示用であり、正しさの判定には使わない。Leaseの解放漏れを調べられる診断を用意する。

APIの配置はアプリ/Plugin contextに限定する。個々のObjectに汎用ComponentやInterfaceを一律追加しない。実際に必要なRuntime/Plugin consumerを確認してから契約を決める。

アプリ終了時の `app.dispose()` はSchedulerの全予約Timer・Lease・単発要求を破棄する。`app.stop()` は一時停止であり、予約とLeaseを保持して `app.start()` から再開できる。Plugin unload時はPlugin contextが所有するLease・予約を個別に解放する。

### 現在の接続範囲

- `app.invalidate()` / Plugin contextの `invalidate()` は描画要求を記録し、Render Pacerのアイドル時計をリセットして、停止中のLoopを起こす。複数回の要求はScheduler内で統合される。
- `keepRendering(reason)` はLeaseを取得し、Leaseが1つ以上ある間はLoopを継続する。Plugin contextから取得したLeaseはunload時に解放する。
- `scheduleAt(time, reason)` / `scheduleIn(delay, reason)` は単調時計（`performance.now()`）に基づく一回限りの描画要求を予約し、取消関数を返す。期限到来時にSchedulerが `invalidate()` を行う。Plugin contextからの予約はunload時に自動取消され、発火済み予約の管理エントリは次の登録時に掃除する。
- MultiplayerのRemote補間・Avatar Presentationは受信時にinvalidateし、補間または時間依存の見た目が変化している間だけLeaseを保持する。Plugin unload時にもLeaseを解放する。
- `src/render-loop.js` は要求・Lease・活動中Hookを調べ、不要ならAnimation Loopを停止する。`invalidate()` / 時刻指定予約 / Lease取得は停止中のLoopを再開する。タブ表示復帰、WebGL Context復帰、XR session開始/終了も再評価する。Simulation ClockとNetwork更新は引き続き描画Loopから独立する。XR中はXR側のAnimation Loopを維持する。 `app.rendering` はLoopの稼働状態、単発描画要求、継続Leaseと予約描画の理由に加え、継続中のHookカテゴリ（`activeHooks`）を読み取り専用で公開し、Debugパネルにも表示する。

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

既知の実行時Hookには活動判定を追加した。今後のPluginも含め、フレームHookは次のいずれかの方法で停止条件を明示する。

1. Simulation/Networkの更新なら `simulation:tick` 等へ移す。
2. 状態変更時だけ必要ならイベントから `invalidate` する。
3. 毎フレーム進行するアニメーションなら、開始時に継続描画Leaseを取得し、終了・キャンセル・Plugin unload時に解放する。
4. プレイヤー移動・カメラ補間・Remote補間などは、停止条件と再開条件を明示する。
5. 毎フレーム実行が本当に必要な拡張は `active: () => true` またはLeaseを明示する。旧形式で `active` を省略したHookは、互換経路として常時活動扱いになる。

既知のCore / Sample consumerへの活動判定とLoopの停止・再開接続は実装済み。未指定Hookを常時活動扱いにする互換ガードは残す。残作業は、外部Pluginを含む回帰確認、モバイル実機での再開・省電力測定、XR実機の確認である。

## 標準設定とユーザー設定

オンデマンド描画は既定で有効。ユーザーは「映像」→「オンデマンドレンダリング」でOFFにでき、OFFではアイドル時もAnimation Loopを継続する。ベンチマークや開発時の比較に使う。設定は `on-demand-rendering` に保存する。Simulation / Networkの周期には影響しない。部分更新はまだ実装していないため、設定項目もない。

| 機能 | 現状 | 将来の標準 |
| --- | --- | --- |
| オンデマンドレンダリング | 「映像」→「オンデマンドレンダリング」で切り替え可能。既定オン | オン |
| 連続描画 | オンデマンドレンダリングをオフにするとアイドル時も継続 | オフ |
| 部分更新・部分描画 | 未実装。限定用途で検証後に判断 | 効果と正しさを確認できた範囲だけオン |

オンデマンドレンダリングのOFFはAnimation Loopを継続するだけの上書きとし、Simulation / Networkの周期には影響させない。部分更新とは独立した設定にする。

部分更新は対応可能な経路だけで適用する。対応条件を満たさないScene・カメラ移動・RenderTarget・XR等では自動的に通常描画へ戻す。ユーザー設定がオンでも、すべてのフレームが部分描画になることを保証しない。描画結果の正しさを優先し、無効化条件が不明な場合は全体描画を選ぶ。

「オンデマンドレンダリング」をオフにするとLoopを継続し、オンが通常のオンデマンド動作となる。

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

1. **Consumer棚卸し**: Core / Sampleの既知の実行時Hookを検索し、活動判定を追加済み。今後追加されるHookは `active` またはLeaseを明示する。
2. **Scheduler / Loop単体**: invalidate、Lease、Loopのstart / sleep / wake / stopを単体テスト済み。
3. **局所移行**: Coreと主要Sampleのフレームconsumerを活動条件付きへ移行済み。未指定Hookは安全側の互換動作でLoop停止を妨げる。
4. **Player / Remote**: 移動、姿勢遷移、着席、写真カメラ、手持ちAim、Remote補間、顔・手トラッキングのWakeupを接続済み。
5. **実機回帰**: 完全静止からの停止、入力・ネットワーク受信後の再開、Context復帰、XR、撮影、Mirror、Shader warmupを実機で検証する。
6. **部分更新の実験**: オンデマンドとは独立して、静的領域など限定用途のPrototypeと測定を行う。

受入条件:

- 完全に静止し、未指定の互換Hookが残っていないSceneでは、1フレームの描画後にAnimation Loopが停止する。
- 自分の入力、Remote State受信、アニメーション開始、顔・手トラッキング結果、UI変更、Asset/Texture準備完了で必要な描画が再開する。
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

## 視点はプラグイン（2026-12-22 方針）

視点（一人称・三人称・俯瞰・固定カメラ等）はCoreに固定せず、
プラグインとして実装する。部屋・イベントごとに切り替え可能とする。

- Coreは契約だけを持つ：カメラの最終姿勢（位置・向き）を誰が
  決めるか、入力をどう渡すか。
- 視点プラグインは入力を受け取り、カメラ姿勢を返す。入力を
  直接奪う形にはしない。
- 既定の視点は標準プラグインとして提供し、差し替え・無効化
  できる。物理エンジン・アバタープロファイルと同じ形。
