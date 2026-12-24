2026-12-24: VRChat書き出しをUnity 2022.3.22f1 / SDK 3.10.7 / UniVRM 0.128.1 のbatch modeで実行し、生成が失敗する不具合を修正（読み込み後のシーン作成によるアバターの破棄、アセット保存時のマテリアル名の消失、色替えシェーダーのコンパイルエラー）。シェーダーは生成時に全パスをコンパイルし、エラーがあれば中止する。ぱっつん前髪は実行時の切断を廃止し、標準アバターのVRMが持つ `Hair Blunt` メッシュと切り替える。未検証: SDK Builder、Build & Test、VRChat上の見た目と表情。Quest版は `quest-model.js` で三角形15,000・メッシュ1・マテリアル2に作り直し、標準アバター4体がSDKの計算でモバイルのMediumとなることを確認した。PC版は `pc-model.js` でメッシュ2・三角形70,000以下に作り直し、含める衣装を書き出し時に選ぶ。標準アバター4体がSDKの計算でGoodとなることを確認した（すべての衣装を含む場合）。

2026-12-22: VRM→VRChat の MaterialValueBinding を追加監査。UniVRM の `_ST_S` / `_ST_T` を統合し、Unity のテクスチャプロパティ `.scale.x/y`・`.offset.x/y` に変換。マテリアルカーブの型も派生Renderer型ではなく `typeof(Renderer)` に修正し、回帰チェックを追加。CI（lint / core / sample）は成功。Unity Editor のコンパイル・SDK Builder・Build & Test は未実施で、実アバターの見た目/再生は未検証。

2026-12-21: V2-08のHost離脱処理を実装（Muse）。endpointに close を追加し未応答要求を host-left で確定、以後の要求を拒否。基準World P2Pでは切断・Host変更を検出してトースト通知。Nodeテストで確認、実機離脱は未検証。

2026-12-21: ai-test-roomテストを剪定（Muse）。展示総当たりの反復を6回×30フレームから3回×10フレームへ減らし（このファイル単体 約92秒→約6秒）、ソース文字列grep・階段段数の固定値・テーブル寸法の固定値といった実装固定型の検証を削除。挙動検証（到達可能性、入口開放、購入フロー、言語キー）は維持。

2026-12-21: V2-08をmultiplayer経由に接続（Muse）。基準World `?share=p2p` でmultiplayerプラグインを載せ、endpoint送受信を multiplayer:send/event に接続。役割は接続後に確定しGuestは途中参加する。模擬hookのNodeテストで収束確認、実機2台P2Pは未検証。

2026-12-21: 基準WorldをPages配信の `/test/` 以下に同梱（Muse）。スマホ実機で確認できるよう `sample:build` で v2-baseline を `--base=./` で dist-sample/test へビルド（workflow変更はGitHub App権限外のため）。配信後の実機確認は未実施。

2026-12-21: V2-08を基準Worldへ接続（Muse）。`?share=host` / `?share=guest` の2タブ共有（BroadcastChannel、`experiments/v2-baseline/sharing.js`）を追加し、扉操作をHost権限経由に切替可能にした。Guestは保存Snapshotを読まず途中参加し、保存UIも出さない。Nodeテストで途中参加・両側収束を確認。実ブラウザ2タブと実P2Pは未検証。

2026-12-21: V2-08のendpoint層を追加（Muse）。multiplayer形メッセージ（world:join/snapshot/request/response/event）へ写す `src/world/world-sharing-endpoint.js` を実装し、loopback模擬通信で途中参加・Guest操作・競合拒否・非member拒否をNodeテスト11件で確認。設計契約を replication-and-presentation.md §8 に追記。現行Sampleへの接続、実P2P、Host離脱通知は未実装・未検証。

2026-12-21: V2-08の単一Host共有層を実装（Muse）。`src/world/world-sharing.js` にtransport非依存のHost（member判定、requestIdによる重複排除、連番Event配信、途中参加用Snapshot）とReplica（Snapshot復元、連番適用、gap検出）を追加し、基準Worldの扉でNodeテスト9件合格。実P2P・実2 Client・離脱再接続は未検証。

2026-12-21: 段ボール運搬の追従バグを修正（Muse）。持った段ボールの見た目が配送パッドに残る問題（追従が毎フレームでなく接続時にしか動かなかった）、購入ボタンの見た目追加、運搬中の設置プロンプト優先を直し、回帰テストを追加。

# 現在地

現在の検証・未解決事項の入口。日報や全変更履歴はGitに残し、ここへ累積しない。分野別の現行仕様は [docs](README.md)、次世代仕様は [v2](v2/README.md) を参照する。

## v2

- [実装状況](v2/current-state.md)：現行にある機能と将来の設計、未検証の区別。
- [MVP](v2/mvp.md) / [TASK](v2/task.md)：受入条件と優先キュー。現行版を `v1` に保存し、mainでv2移行中。[基準World・計測](v2/baseline.md) の階段・直接操作・壁越し操作の回帰は合格。V2-05のLocal proofは基準扉で論理State・WorldAction・確定Eventと表示再構築を検証した。別World再利用とV2-06の固定Object Snapshot・保存/Export/Importを実装し、Nodeで復元と拒否を確認した。WorldAction / EventのJSON契約を整理し、[Chrome CI](https://github.com/kmmz532/metaroom/actions/runs/50749078945) で実IndexedDB・保存/復元・複数タブ・Export/ImportとCanvasラベル/Colliderを確認済み。V2-08の単一Host共有は実機2台で扉の同期を確認済み。次の作業は [TASK](v2/task.md) の「次の具体作業」を参照。
- [設計・開発コスト・性能](v2/maintainability.md)：Git履歴の証拠、軽量化と開発容易性の比較方法。

## 現行の未解決・検証事項

| 領域 | 次に確認すること |
| --- | --- |
| 共通Interaction / Portal | Which Shojiの場所選択と庭園入口を共通化、人物設定を近接限定、既定自動接近2.5m（暫定）、形状Queryを一部導入した。実機で誤表示・遷移・複数部屋/階への影響を検証。 |
| PWA / Renderer | 復帰時の文字黒化にCPU画素保持・Canvas再転送・WebGL復元を導入。実機で原因特定と復旧/入力・最大停止・メモリを検証。複数タブの同時更新、サンプルと共通PWA実装の統合も比較。 |
| Night Hotel / Which Shoji | 室生成・経路・隠れ動作・暗さ/音・追跡・アイテム・MetAIの修正が継続。最新の仕様は各 [Night Hotel](../sample/rooms/night-hotel/README.md) / [Which Shoji](../sample/rooms/which-shoji/README.md) とテストを確認。実機の表示・操作、実P2P、全区間の攻略、320〜430px縦/短い横画面・同時移動と操作・メニュー/結果を検証。 |
| MetAI / Avatar | [AI Companion](../sample/plugins/ai-companion/README.md) とゲーム別制約を参照。描画・会話・推論モデル初回ロード/停止、行動選択・表情、実機/複数端末、外見編集と視点復帰を検証。推論を描画・必須のゲーム基盤から分離する。[カスタマイズと VRM 保存](plugin-api.md#avatar-customize-プラグイン)は、目の形を頂点に焼き込んだ Voxel の再読み込み、Shell の未使用衣装素材の除去、服装切替後の再描画要求をテスト済み。実ブラウザの操作と Unity での取り込みを確認する。 |
| AIテストルーム | 展示は個別モジュールへ分割、店舗/カジノ・ネットワーク実習室等のゲームループを継続改善中。現状は `sample/rooms/ai-test-room/` と関連テストから確認。実機・実ネットワーク・外観、配置クリアランス、共有操作を検証。 |
| パフォーマンス / Asset | 以前の測定値は下の履歴参照。最新の冷/温起動・renderer.info・フレーム時間・ヒッチ・メモリ・通信量・実機を測る。素材出典・利用条件、互換性、負荷を確認。 |

2026-12-21の共通修正 [a79b7c0](https://github.com/kmmz532/metaroom/commit/a79b7c06e1c78fe401ab3332309104837ea67c98) はNode回帰・Lint・Viteビルドと [CI/Pages](https://github.com/kmmz532/metaroom/actions/runs/50708466025) の成功を確認した。実機と実ネットワーク検証を代替しない。

## 履歴と過去の実測

2026-12-21までの詳細な作業記録・検証結果・未確認項目は [旧HANDOFF（固定コミット）](https://github.com/kmmz532/metaroom/blob/a79b7c06e1c78fe401ab3332309104837ea67c98/docs/HANDOFF.md) に保持している。必要な変更のみGit履歴/関連コミットから参照する。現行の挙動は最新ソースとテストで確認する。

次の意味のある区切りでは、関連行を更新し、解決済みの項目は取り除く。過去の証拠はコミットに残る。
