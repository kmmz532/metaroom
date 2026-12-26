# v2 Tasks — 優先キューと判断点

**候補（レビュー対象）**。MVPの目的・範囲・受入条件は [mvp.md](mvp.md)、実装済み・未完成の区別は [current-state.md](current-state.md) を正本とする。旧チェックリストはGit履歴に残す。ここでは次に着手する仕事、依存、証拠を管理する。

ステータス: **待機 / 着手可 / 実施中 / 検証待ち / 完了 / 保留**。調査と採用、試作と本実装を区別する。検証待ちを完了にしない。実行可能な項目から着手してよいが、依存・判断点を無視しない。

## 1. 初期の意思決定

現時点の推奨。結論を永久に固定しない。変更時は理由、実装/移行コスト、受入条件への影響を記録する。

| 判断点 | 推奨 | 決める材料 |
| --- | --- | --- |
| MVPの共有範囲 | Local proof先行、MVPは2参加者のP2Pまで | Visionの運営/共有、本物の通信・障害試験 |
| 物理 | 現行Collision/Spatialを基準に必要な部分を交換 | 階段・複数階・Collider・形状Queryの正しさと計測 |
| 論理モデル | IDと小さなState/WorldAction契約を一機能で実証 | 既存SharedStates/ObjectTraitからの移行範囲、直接接続、複雑さ・実行コスト |
| 保存 | 小さなVersion付きSnapshotから。World全体の汎用保存は後 | A4/A5/A6の保存・復元試験 |
| 将来の互換性 | v2移行時の破壊は許容。Core/デフォルト付属PluginのStable APIを中心に変更を局所化、互換Adapterは例外。一般Plugin間は現行の直接連携を基本 | [互換性方針](compatibility.md)、固定Room/Plugin fixture、データ移行の実証 |
| Plugin・Avatar | 信頼する起動時Pluginを基準、停止処理を保証。Avatarは既存デフォルトとPlaceholder | Providerの必要性、資源解放、公開入口 |
| 対応端末・性能 | PC・Android/iOSを候補に実測、数値目標は比較後確定 | 実機・回線・画質・キャッシュ・資源計測と利用体験 |

## 2. 優先キュー

各作業は成果物が小さく独立し、関連テストと比較条件を持つ。設計の調査に必要な範囲だけ既存ファイル/Pluginを棚卸しする。全ファイルの分類、全仕様の確定まで実装を待たない。

開発は `main` で進め、着手前の現行実装は `v1` ブランチに保存した。実装を直接更新・置換し、不要になった旧経路は除去する。v2のリリースを意味するものではない。

| ID / 状態 | 作業・成果 | 依存 / 完了条件 |
| --- | --- | --- |
| V2-01 / 検証待ち | 基準Worldと評価シナリオを作成。2階、別Room、操作Shape、静的/動的表示、共有装置、Seed。既存デバッグ・テストを再利用。2026-12-24に現在のmainで再実行し、基準World＋共有＋WorldRuntimeのNodeテスト20件合格（TODOなし）と計測を[baseline.md](baseline.md)に記録。配信中の基準World到達とCI/デプロイ成功も確認。 | A1–A11の再現に使える小さなfixtureと起動手順はある。A1・A2・A3・A7の操作はHeadless Chromeで合格（[baseline.md](baseline.md)）。残りは実機での確認。 |
| V2-02 / 実施中 | 現行基準と開発コストを測る。2026-12-24にカタログを再計測し、計測を `npm run v2:catalog` で再現可能にした。配信物の取得量（全部入りgzip約561kB、軽い版約466kB、Sample初期JS約743kB）も実測して[catalog.md](catalog.md)に記録。 | V2-01のシナリオ、[評価方法](maintainability.md)。関連source/exports/Hook登録と取得量は記録済み。実行負荷（フレーム時間・描画回数）はPCのHeadless Chromeで計測した（`npm run sample:measure`、[baseline.md](baseline.md)）。サンプルの起動と全か所の描画は、Pagesへの配信前に自動で確認する（`npm run sample:verify`）。操作可能までの時間も同じコマンドで計測する。残りはスマートフォン実機の計測。 |
| V2-03 / 実施中 | 操作候補の直接操作優先・支持面問い合わせの一本化・基本遮蔽を実装。基準階段・壁越し操作はNodeで合格。PC/タッチからの操作候補、Shape・Reach・自動接近・到着検証を小物/大型/上下階に統一。Collider/Spawn/Approach Poseの診断表示・配置チェックを試作。2026-12-24に配置チェック（`checkPlacement`）を実Collider形式（`minX`/`topY`/`round`）へ統一し（旧 `min`/`max` 配列形式は廃止）、宣言された接近位置が塞がれている自動接近は開始前に理由付き通知 `action:approach-failed` で止めるようにした（停滞・時間切れ・到着時不達も同通知）。2026-12-25に制作者APIへ操作の宣言（`addBox({ interact: { verb, run } })`・複数操作の配列・`addInteractable`）を追加し、登録先への手書き登録なしで近くの操作を付けられるようにした。同日に座席の宣言（`addBox({ seat: true })`・`addSeat`）も追加し、座面の座標を手で計算しなくてよいようにした。 | V2-01、A1/A2。現行テストに同条件の回帰追加、範囲と方式の計測。残りは診断表示の画面化、裏面制約、実ブラウザでの操作感。必要なら物理方式を比較。 |
| V2-04 / 実施中 | Portal/メニュー/再スポーン共通の局所Destination、遷移状態・取消・失敗復帰。 | V2-01、A3。[World Navigation](world-navigation.md)。既存Garden/Which Shojiの動作を維持。局所Destination契約（`src/world/destination.js`：登録・解決・遷移中の重複拒否・取消・失敗時現状維持）を実装しNodeテスト済み。Sampleの場所メニュー/再スポーンは `sample/navigation.js` 経由で接続済み（`roomId`）。Portal本体も `destinationRef`＋Destination登録で到着位置・向きを解決し、解決失敗時はその場に留まって `portal:failed`（理由付き）を通知する。Sampleのゲート到着地点はsample-worldがDestination登録する。 |
| V2-05 / 検証待ち・優先 | 基準扉の論理State、安定ID、WorldAction・Validation・Eventと表示/Colliderの投影を実装。型登録による動的Objectの生成・破棄・Snapshot復元、ObjectGroupの階層・Transform・Keep World/Keep Local Reparent・Ungroup・動的Object Cloneも追加。Snapshot schema v2へ拡張。要求の `actionType` とEventの `eventType` を区別するJSON契約を確定。既存SharedStates入口を接続。 | V2-02、A4。Three.js/DOMなしのテスト、成功/拒否、表示破棄からの復元はNodeで合格。別World（独立したcounterルール）でもNodeで再利用を確認。基準WorldのHeadless ChromeでWorldActionと表示/Colliderを確認。移行費用、既存Stateの置換範囲は未検証。 |
| V2-13 / 実施中・優先 | 共有する物をclassで書く `context.entities` を本体へ追加し、全機能（ゲームのホテルと旅館、ボール、ランプ、トロッコ、画面・モニター・動画のURL、りんご籠、スペースペン、お絵かき、物の移動、AIの仲間の外見、AIテストルームの展示）を移行した。旧方式の `context.shared`・共有のロック・`StateSync` は削除した。契約は[状態同期](replication-and-presentation.md#11-原則-マルチを意識せずに作れる)。2026-12-24にChromeの2〜3画面を実P2Pで接続し、同時操作の競合、線・りんご・URL・動画・絵・トロッコの一致、途中参加での復元、退出時の返却を確認した。ホテルと旅館も実P2Pで、入室・入口から離れた参加者の入室拒否・操作の共有・退出を確認した。隠れる操作と引き出しは通信を模擬したNodeテストで確認した。 | 物の動的な追加・削除・複製、物のまとまり、増減を含む保存を追加し、`WorldRuntime` と専用の共有層を廃止した。通信を模擬したNodeテストで、同時の追加・削除、途中参加、失敗時の復元を確認した。実P2Pの2画面でも、途中参加、同時の追加、まとまりの移動、削除の一致を確認した。参加者に見せない状態（`secret`・`reveal`）を追加し、ほかの参加者の内容が通信に含まれないことをNodeテストで、手札の配布と拒否を実P2Pの2画面で確認した。2026-12-24に同一PCのChrome 4画面を実P2Pで接続し、同時操作、途中参加、物の取り合い、`secret` の同時操作、参加者とHostの退出を確認した。通信量は、動く物1個と持つ物1個でHostの送信が約27 KB/s、参加者の送信が約6 KB/s、静止中の3人でHostの送信が約1.7 KB/s（アバター等を含む）。確認中に、Hostのページ移動と異常終了を参加者が検出しない不具合を修正した。異常終了の検出には約17秒を要する。残りは、スマートフォン実機と5人以上の検証。 |
| V2-06 / 完了 | 固定Object集合のVersion付きSnapshot、IndexedDB保存と保存版の競合拒否、基準WorldのSave/Export/Importを実装。 | V2-05、A5/A11。NodeでJSON往復・一括復元・破損/非互換拒否・表示再構築・保存契約を確認。[専用Chrome CI](https://github.com/kmmz532/metaroom/actions/runs/50749078945) で実IndexedDB・再起動・複数タブ・Export/Import・破損保存の拒否を確認。完了範囲は固定Object集合の基準World。動的Object・形式移行・実機は別途。 |
| V2-07 / 実施中 | 復帰・寿命の契約を小さく実証。Clientの `app.stop()` / `app.dispose()`、Player / Plugin / Scheduler / UI / 入力の破棄経路と、Avatarの進行中準備/読み込みの終了処理を追加。PWA文字黒化ログ/実機再現、Task取消の実機確認は未完了。Canvasテクスチャ復帰（可視優先・予算内バッチ再アップロード、contextrestored再描画とdispose時解除）はNodeテストで固定済み。 | V2-01、A7/A11。[Presentation Lifecycle](presentation-lifecycle.md)。強制Context Loss・実機反復・残留メモリ/停止時間を記録。 |
| V2-08 / 実施中 | 単一Hostの共有。送信元・対象・競合・途中参加・離脱を扱う。初期実装の `world-sharing` は廃止し、`context.entities`（V2-13）へ統一した。基準Worldは `?share=p2p` で扉を共有する。 | A6/A10。Nodeテストと実P2Pの2〜3画面で確認済み。実機2台での扉の同期は旧実装で確認した（2026-12-21）ため、現行の実装で再確認する。 |
| V2-09 / 実施中 | Plugin/Action契約の見える化、最小Manifest・Platform API Version適合検査（`src/plugin-manifest.js`：id/version・API範囲・必要Plugin IDをコード実行前に検査し、不明Versionを成功扱いしない。Nodeテスト合格）、Core/標準付属Plugin公開APIの安定性区分、最小Plugin例、診断、登録と購読のScope。context棚卸し・`context.app`廃止・hooks入口統一（`context.hooks`が正、既知hook名は `src/hook-names.js`）は実施済み。旧入口 `context.on/emit/app` の使用ゼロはテストで固定する。dialog/showToast/modal/frameは`context.ui`、scene/camera/renderer等は`context.render`、controlsは`context.input`へ移行済み。contextへ内部項目（measure/settingsUi/menuUi/host）は出さず、旧入口の使用ゼロ（分割代入含む）をテストで固定。PluginGroup（`src/plugin-group.js`）を公開API化し、宣言検査・依存解決・共有参照・巻き戻しをテストで固定。公開APIの安定性区分（`src/api-stability.js`、`apiStability()`）を全入口名に付け、未分類の公開をテストで弾く。自分のアバター操作も標準プラグイン化した（`player-control`、`src/plugins/player-control/`、Sample移行済み、外すと`context.player`を取り下げてdispose。script版向け`createPlayer`直接呼び出しは同じ実体として残す）。 | V2-02と並行。A8/A9/A11、[Extensions](extensions.md)・[Compatibility](compatibility.md)・[UI](ui-architecture.md)。不一致はコード実行前に検査し、停止失敗時も他のScopeとデータを壊さない。標準Pluginの停止後に資源が残らないことは `npm run plugins:verify` で検査する。この検査により、audioの操作の監視とAudioContextが残る不具合を修正した。 |
| V2-10 / 実施中 | 第三者向け小Worldテンプレート・再利用Plugin。独立した作成・実行・共有。将来の適合試験用に公開APIのみを利用するリリースfixtureを固定し、Core/標準付属Pluginの内部変更後も修正なしで動くか検証。 | V2-03〜09の必要部分、A9。新規コンテキストから公開入口のみを用いて追加でき、現行との読込量/成功/手戻りを比較。早期スモーク試験を実施済み（2026-12-21、新規コンテキストAIが公開文書のみでカウンター装置を作成・実行成功）。穴はimport先・コンストラクタ・handler形状・拒否code一覧・セットアップ手順で、`metaroom/world`公開入口とdocs/world-runtime.mdの最小例で塞いだ。`examples/minimal-world` を公開入口のみの固定fixtureとし、fixture側テストも内部importなしを固定（Manifest/PluginGroup検査は `metaroom/plugin-host` からも公開）。JSON importは属性付き（`with { type: 'json' }`）に統一し、NodeのESMでも読める形にした。独立したリポジトリの実例として、[nighthotel](https://github.com/kmmz532/nighthotel) をscript版と `Metaroom.modules` のみで動作する構成にした。複数のアプリで使用するプラグインは、公式PluginGroup [metaroom-extrapack](https://github.com/kmmz532/metaroom-extrapack) に分離し、アプリ同士の依存をなくした。判明した課題は、script版の版を固定できないこと（`0.0.1/` も配信のたびに更新される）と、sampleとの約100ファイルの重複である。 |
| V2-11 / 待機 | MVP受入・配布レビュー（対応環境、性能、互換、失敗、権限、データ、文書）。 | A1–A11の証拠、実機・実通信・制作者試験、基準値を確定。未確認を明示、重大問題を解決するまで完了にしない。 |
| V2-12 / 実施中 | Schedulerに汎用の `scheduleAt(time)` / `scheduleIn(delay)` を追加し、app/Plugin contextへ公開。Plugin unload時の予約取消も接続。まばたきはその最初の利用例。RemoteとLocalのAvatar PresentationはTransform/Morph/Material変化を共通判定し、活動中だけそれぞれLeaseを保持する。Remoteのまばたき時はAvatar LODを一度強制更新する。Remote Playbackは壁時計ベースで進め、通常の手動dt経路は維持。Animation Loopの停止・再開は実装済み。毎フレームのフックは、描画を継続する条件を `active` で宣言する。CIの起動確認（`npm run sample:verify`）が、各場所で宣言漏れを検出する。 | [Rendering](rendering.md)、V2-02。残るframe/Player/Plugin consumer移行、停止・再開・Plugin unload・XR・撮影・Context復帰の回帰試験。app.dispose()でScheduler予約・Leaseを一括解放する。一般Scene ObjectのOcclusion Cullingは未実装で別途評価。部分更新も別Prototypeとして効果を測定。 |

**次の具体作業**: V2-13の残り、V2-01とV2-07の実機確認（操作・バックグラウンド復帰）、V2-05の移行費用・置換範囲。機能追加より検証を優先する。

描画設定は「映像」→「オンデマンドレンダリング」で切り替える。既定はオン（アイドル時に描画Loopを停止）。オフにするとアイドル時も連続描画する。ユーザーが指定した最大フレームレート、ブラウザーのバックグラウンド制限、端末スリープは上書きしない。シミュレーション時計・ネットワーク処理の継続可否とは独立させる。

## 3. 後続バックログ（優先順位未確定）

MVPに必要な項目は上のキューへ昇格させる。重複したチェックリストを増やさず、詳細は担当設計文書へ置く。

| 領域 | 後続課題 |
| --- | --- |
| [World/Object](object-model.md) | 全種類のEntity/型/所属/親子を整理、ObjectGroupのTransform・Reparent・Clone・Delete、Prefab、既存ObjectType/Traitの移行。 |
| [Architecture](architecture.md) / [Replication](replication-and-presentation.md) | Protocol/Transport適合、型・数値・時刻・Seed、順序/再送・Authority移譲、予測/補正、アニメーション/表情/IK、Remote Runtimeの認証・永続化。単一Hostを基準にSub-Host/Interest管理を比較。 |
| [Physics](physics-and-collision.md) / [Interaction](interaction.md) | Collider生成・更新・破棄、全形状/斜面/複合物・階を検証、Physics Engine/Hybridの比較、Sleep・時間評価・Event-driven、Room越え相互作用とWorld Clock。 |
| [Extensions](extensions.md) / [Core境界](core-boundaries.md) | Plugin全体の用途・権限・配布区分、配布時のManifest/Version、依存・循環、実証されたProvider差替え要件、隔離・CPU/RAM上限、動的追加/Pack・依存解決、Migration/rollback、Pluginデータと削除。 |
| [UI](ui-architecture.md) | Platform/World/Contextual UIの棚卸し、UI Provider Add/Hide/Replace、競合・停止/異常復帰、Full Shell置換、安全な退出・フォーカス・設定。 |
| [Content](content-and-distribution.md) / [Libraries](libraries.md) | 形式/Provider、共通Rig/表情、巨大/不正Asset、キャッシュ・取得元/Hash/License、VRM/MMD/glTF等の責務、独立p2p/avatarのAPI・対応環境・Packaging・例・SemVer・外部Demo。 |
| [Navigation](world-navigation.md) | 独立WorldのEndpoint/ManifestとDirect Handoff、戻り先・ユーザー同意、認証・公開/参加制御、Federation/Gateway/Relay。 |
| [Source Layout](source-layout.md) / [保守性](maintainability.md) | 必要な領域のimport/公開Export/循環を調査（特にplayer/avatar-loader、multiplayer分割）。互換Entry Point、診断、World/Entity Inspector、ソースと生成物、Document/AIコスト比較、不要APIの廃止。 |
| 運営・永続化 | Storage Provider、Backup/Restore/Schema migration、Quota、利用者データ、Audit/Mute/Block/Kick、失敗・不正・信頼境界のテスト。 |
| 利用機能 | Friends/Groups/Chat/Voice/Events、独立Directory/Marketplace、Editor/Launcher、AI制作、XR、全クライアント対応。既存機能はv2移行で失わないこと。 |

## 4. タスクを完了する方法

目的/受入条件 → 必要な現在の境界と代替案 → 最小変更 → 自動テスト・必要なブラウザー/実機/計測 → 判断（継続・変更・撤回）。完了時にコード/テスト/計測の参照と残課題を短く残す。ドキュメントだけの変更はリンク・整合性を確認する。変更が実行コードに及ぶ場合は関連テスト・Lint・Build・CI、対応する実機検証を確認する。

MVPと証拠が変わった場合は該当文書を更新する。TASKに履歴を累積せず、完了した結果はコミット・テスト・根拠から追跡できるようにする。
