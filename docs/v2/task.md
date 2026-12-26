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

| ID / 状態 | できていること | 残り・完了条件 |
| --- | --- | --- |
| V2-01 / 検証待ち | 基準Worldと評価シナリオ。NodeテストとHeadless ChromeでA1・A2・A3・A7が合格（[baseline.md](baseline.md)）。Pagesの `/test/` で配信。 | 実機での操作確認。 |
| V2-02 / 実施中 | 規模・Hook・取得量（`npm run v2:catalog`、[catalog.md](catalog.md)）、PCの実行負荷と起動時間（`npm run sample:measure`）、配信前の全場所の描画確認（`npm run sample:verify`）。 | スマートフォン実機の計測。 |
| V2-03 / 実施中 | 操作候補・Shape・Reach・自動接近・基本遮蔽の統一、配置チェック（`checkPlacement`）、理由付きの接近失敗、操作と座席の宣言API。 | 診断表示の画面化、裏面制約、実機での操作感。A1/A2。必要な場合は物理方式を比較する。 |
| V2-04 / 実施中 | Destination契約（登録・解決・重複拒否・取消・失敗時の現状維持）を、場所メニュー、再スポーン、Portalに適用。 | A3の実機確認。[World Navigation](world-navigation.md)。 |
| V2-05 / 完了 | 論理State、安定ID、WorldAction、検証、Event、表示とColliderの投影、動的な生成・破棄・複製、ObjectGroup、Snapshotからの復元。Three.jsとDOMのないNodeテスト、別Worldでの再利用に合格。既存Stateの置換範囲と移行費用を実例で評価（[state-migration.md](state-migration.md)）。 | 隕石ゲームとペグ落としの移行は、改修する機会に行う。 |
| V2-06 / 完了 | Version付きSnapshot、IndexedDB保存、競合拒否、Export/Import。実IndexedDBは[専用Chrome CI](https://github.com/kmmz532/metaroom/actions/runs/50749078945)で確認。 | 範囲は基準World。形式移行と実機は別途扱う。 |
| V2-07 / 実施中 | Client / Player / Plugin / Scheduler / UI / Avatarの破棄経路、Canvasテクスチャの復帰。 | PWAの文字黒化とTask取消の実機確認、強制Context Loss・反復時の残留メモリの記録。A7/A11、[Presentation Lifecycle](presentation-lifecycle.md)。 |
| V2-08 / 実施中 | 単一Hostの共有を `context.entities`（V2-13）へ統一。基準Worldは `?share=p2p` で扉を共有する。 | 現行の実装での実機2台の再確認。A6/A10。 |
| V2-09 / 実施中 | Manifest・Platform API Versionの検査、公開名の安定性区分、公開するファイルの明示（`package.json` の `exports`）、依存の向きの自動検査、担当APIへ整理した `context`、PluginGroupと個別の無効化、停止後の資源検査（`npm run plugins:verify`）。 | 配布時の署名・Version選択・更新UI。`experimental` の入口を `stable` にする判断。A8/A9/A11、[Extensions](extensions.md)・[Compatibility](compatibility.md)。 |
| V2-10 / 実施中 | 公開入口だけを使用する雛形 `examples/minimal-world`、script版で動作する独立アプリ [nighthotel](https://github.com/kmmz532/nighthotel)、公式PluginGroup [metaroom-extrapack](https://github.com/kmmz532/metaroom-extrapack)、版番号で固定できるscript版の配信。 | 公開文書だけを用いた新規制作の再試験（A9）。読込量・成功・手戻りを比較する。 |
| V2-11 / 待機 | — | A1–A11の証拠、実機・実通信・制作者試験、基準値の確定。未確認を明示し、重大な問題を解決するまで完了にしない。 |
| V2-12 / 実施中 | 時刻指定の描画予約、活動中だけ描画を続けるLease、毎フレームのHookの `active` 宣言とCIでの宣言漏れ検出、描画Loopの停止・再開、XR・撮影・Context復帰の回帰試験。 | XR実機の確認。Occlusion Cullingと部分更新は別途評価する。[Rendering](rendering.md)。 |
| V2-13 / 実施中・優先 | 共有する物の標準 `context.entities` へ全機能を移行し、旧方式を削除。動的な追加・削除・複製、まとまり、保存、`secret` / `reveal`。同一PCのChrome 4画面の実P2Pで、同時操作・途中参加・退出を確認。通信量は、動く物1個と持つ物1個でHostの送信が約27 KB/s。Hostの異常終了は約10秒で検出し（従来は約17秒）、Hostの画面が9秒停止しても切断しないことを実P2Pの2画面で確認。契約は[状態同期](replication-and-presentation.md#11-原則-マルチを意識せずに作れる)。 | スマートフォン実機と5人以上の検証。Hostを信頼できない用途は対象外とする（[適用範囲](../world-runtime.md#参加者との共有)）。 |

**次の具体作業**: V2-13の残り、V2-01とV2-07の実機確認（[手順](../device-check.md)）、V2-03の診断画面。機能追加より検証を優先する。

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
| [Source Layout](source-layout.md) / [保守性](maintainability.md) | `multiplayer.js`・`screen/surface.js` の分割。互換Entry Point、診断、World/Entity Inspector、ソースと生成物、Document/AIコスト比較、不要APIの廃止。 |
| 運営・永続化 | Storage Provider、Backup/Restore/Schema migration、Quota、利用者データ、Audit/Mute/Block/Kick、失敗・不正・信頼境界のテスト。 |
| 利用機能 | Friends/Groups/Chat/Voice/Events、独立Directory/Marketplace、Editor/Launcher、AI制作、XR、全クライアント対応。既存機能はv2移行で失わないこと。 |

## 4. タスクを完了する方法

目的/受入条件 → 必要な現在の境界と代替案 → 最小変更 → 自動テスト・必要なブラウザー/実機/計測 → 判断（継続・変更・撤回）。完了時にコード/テスト/計測の参照と残課題を短く残す。ドキュメントだけの変更はリンク・整合性を確認する。変更が実行コードに及ぶ場合は関連テスト・Lint・Build・CI、対応する実機検証を確認する。

MVPと証拠が変わった場合は該当文書を更新する。TASKに履歴を累積せず、完了した結果はコミット・テスト・根拠から追跡できるようにする。
