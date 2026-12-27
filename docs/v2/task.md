# v2 Tasks — 優先キューと判断点

**候補（レビュー対象）**。MVPの目的・範囲・受入条件は [mvp.md](mvp.md)、実装済み・未完成の区別は [current-state.md](current-state.md) を正本とする。旧チェックリストはGit履歴に残す。ここでは次に着手する仕事、依存、証拠を管理する。

進捗は優先キューのチェックリストで管理する。調査と採用、試作と本実装を区別し、検証を終えるまで `[x]` にしない。検証はChromeの自動検査（模擬のタッチ・VR機器、同一PCの複数画面を含む）で足りるものとし、実機での確認は完了条件に含めない（2026-12-27の方針）。実機でだけ起きる問題は、見つかった時点で新しい項目にする。実行可能な項目から着手してよいが、依存・判断点を無視しない。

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

凡例: `[x]` は完了、`[ ]` は未完了。未完了の項目には、**手元**（すぐに着手できる）、**判断**（方針の決定が先）、**機会**（該当箇所を改修するときに行う）を付ける。

### 全体

- [x] V2-01 基準Worldと評価シナリオ
- [x] V2-02 規模と負荷の計測
- [x] V2-03 操作と配置の診断
- [x] V2-04 場所の移動
- [x] V2-05 論理StateとWorldAction
- [x] V2-06 保存とExport/Import
- [x] V2-07 破棄と復帰
- [x] V2-08 単一Hostの共有
- [ ] V2-09 PluginとAPIの公開契約（残り: 判断）
- [x] V2-10 制作者向けの配布
- [x] V2-11 MVPの総合判定
- [x] V2-12 描画とXR
- [x] V2-13 共有する物の標準

### 次に進める作業

MVPの範囲で手元に残る作業はない。V2-09の判断を除き、[MVPの後の計画](#mvpの後の計画)へ進む。

実機で確認する場合は [手順](../device-check.md) に従う。

### V2-01 基準Worldと評価シナリオ（完了）

- [x] 基準Worldと評価シナリオの作成
- [x] NodeテストとHeadless ChromeによるA1・A2・A3・A7の合格（[baseline.md](baseline.md)）
- [x] Pagesの `/test/` での配信

### V2-02 規模と負荷の計測（完了）

- [x] 規模・Hook・取得量の計測（`npm run v2:catalog`、[catalog.md](catalog.md)）
- [x] PCの実行負荷と起動時間の計測（`npm run sample:measure`）
- [x] 起動の転送量・時間の上限とCIでの検査（`npm run sample:startup`、[上限](baseline.md)）
- [x] 配信前の全場所の描画確認（`npm run sample:verify`）

### V2-03 操作と配置の診断（完了）

- [x] 操作候補・Shape・Reach・自動接近・基本遮蔽の統一
- [x] 配置チェック（`checkPlacement`）と理由付きの接近失敗
- [x] 操作と座席の宣言API
- [x] 診断表示の画面化（設定の「デバッグ」→「配置と操作の診断」）
- [x] 裏面制約（操作の `front`）

### V2-04 場所の移動（完了）

- [x] Destination契約（登録・解決・重複拒否・取消・失敗時の現状維持）
- [x] 場所メニュー、再スポーン、Portalへの適用（[World Navigation](world-navigation.md)）

### V2-05 論理StateとWorldAction（完了）

- [x] 論理State、安定ID、WorldAction、検証、Event
- [x] 表示とColliderの投影、動的な生成・破棄・複製、ObjectGroup、Snapshotからの復元
- [x] Three.jsとDOMのないNodeテスト、別Worldでの再利用
- [x] 既存Stateの置換範囲と移行費用の評価（[state-migration.md](state-migration.md)）
- [ ] **機会** 隕石ゲームとペグ落としの移行（完了条件には含めない）

### V2-06 保存とExport/Import（完了）

範囲は基準Worldとする。形式移行と実機は別途扱う。

- [x] Version付きSnapshot、IndexedDB保存、競合拒否、Export/Import
- [x] 実IndexedDBでの確認（[専用Chrome CI](https://github.com/kmmz532/metaroom/actions/runs/50749078945)）

### V2-07 破棄と復帰（完了）

A7/A11、[Presentation Lifecycle](presentation-lifecycle.md)。

- [x] Client / Player / Plugin / Scheduler / UI / Avatarの破棄経路
- [x] Canvasテクスチャの復帰
- [x] 強制Context Lossの反復と残留メモリの記録（`npm run sample:recovery`、[結果](baseline.md#contextの喪失のくり返し)）

### V2-08 単一Hostの共有（完了）

- [x] `context.entities`（V2-13）への統一
- [x] 基準Worldの扉の共有（`?share=p2p`）

### V2-09 PluginとAPIの公開契約

A8/A9/A11、[Extensions](extensions.md)・[Compatibility](compatibility.md)。

- [x] Manifest・Platform API Versionの検査、公開名の安定性区分
- [x] 公開するファイルの明示（`package.json` の `exports`）、依存の向きの自動検査
- [x] 担当APIへ整理した `context`
- [x] PluginGroupと個別の無効化
- [x] 停止後の資源検査（`npm run plugins:verify`）
- [x] 配布時の署名・Version選択・更新UIの要否（現時点では作らない。実行中に外部のPluginを導入する機能がなく、版番号付きURLと固定コミットで版を選択できるため。導入画面を作る際に再検討する）
- [x] 共有する物（`EntityObject`・`Component`）の、将来の変更に対する欠陥の修正（保存の対応を名前にする、状態から決める当たり判定、本体の名前の衝突の検出、規則から内部を参照できない `this.world`）
- [x] 共有する物の入口（`EntityObject`・`Component`・`ObjectView`）の `stable` 化
- [ ] `stable` のAPIへのJSDocの追加と、型定義（`.d.ts`）の生成。[見た目の部品を直接押す操作](../plugin-api.md#見た目の部品を押す)・質感・入門文書の後に行う
- [ ] **判断** 脱出ゲーム（station-meta）での利用実績を材料にした、そのほかの `experimental` の入口を `stable` にする範囲

### V2-10 制作者向けの配布（完了）

- [x] 公開入口だけを使用する雛形 `examples/minimal-world`
- [x] script版で動作する独立アプリ [nighthotel](https://github.com/kmmz532/nighthotel)
- [x] 公式PluginGroup [metaroom-extrapack](https://github.com/kmmz532/metaroom-extrapack)
- [x] 人が約30分で部屋を作る[入門文書](../getting-started.md)と、文書の手順と完成例が一致することの検査
- [x] 版番号で固定できるscript版の配信
- [x] 公開文書だけを用いた、小さいモデルによる新規制作の試験と再試験（A9、[結果](baseline.md#小さいモデルによる試験)）

### V2-11 MVPの総合判定（完了）

未確認を明示し、重大な問題を解決するまで完了にしない。

- [x] A1–A11の証拠と判定（[mvp.md](mvp.md#総合判定2026-12-27)）
- [x] 起動・描画・Context喪失時のメモリの合格値の確定（[baseline.md](baseline.md#性能の合格値)）

### V2-12 描画とXR（完了）

[Rendering](rendering.md)。

- [x] 時刻指定の描画予約、活動中だけ描画を続けるLease、描画Loopの停止・再開
- [x] 毎フレームのHookの `active` 宣言とCIでの宣言漏れ検出
- [x] XR・撮影・Context復帰の回帰試験（`npm run sample:recovery`）
- [x] VRの中でのメニュー・ダイアログ・持ち物・表示面の操作と、模擬の機器による検査（`npm run sample:vr`）
- [x] Occlusion Cullingと部分更新の評価（採用しない、[計測](baseline.md#遮蔽カリングと部分更新の評価v2-12)）

### V2-13 共有する物の標準（完了）

契約は[状態同期](replication-and-presentation.md#11-原則-マルチを意識せずに作れる)。Hostを信頼できない用途は対象外とする（[適用範囲](../world-runtime.md#参加者との共有)）。

- [x] `context.entities` への全機能の移行と旧方式の削除
- [x] 動的な追加・削除・複製、まとまり、保存、`secret` / `reveal`
- [x] 同一PCのChrome 4画面の実P2Pによる、同時操作・途中参加・退出の確認
- [x] 通信量の計測（動く物1個と持つ物1個で、Hostの送信が約27 KB/s）
- [x] Hostの異常終了の検出（約10秒）と、Hostの画面が9秒停止しても切断しないことの確認
- [x] 同一PCのChrome 5・8・12画面の実P2Pによる検証（[baseline.md](baseline.md#5人以上での共有)、CIでは8画面）
- [x] 満員のルームへの参加を、理由を表示して断る

### MVPの後の計画

順序は候補とする。CとEを重視する。

1. **C** AIがWorldを作りやすくする：公開文書だけでの制作、誤りの理由の表示、画面の確認手段。アバターの設定（モデル・着せ替え・表情・作者・License）を1つのJSONにまとめる形式を候補に含める
2. **E** 標準の画面（メニュー・ダイアログ・HUD）を差し替えられるようにする
3. **A** 自分のサーバーで動くWorld
4. **D** ほかのWorldとの接続
5. **B** 見ながら作る編集機能

### 補足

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
