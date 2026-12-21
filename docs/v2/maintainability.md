# 開発容易性・保守性・性能の設計

**方針と検証仮説**。設計の最適性はコード量や抽象化の多さではなく、利用体験・変更容易性・実行時の計測で評価する。手順の一般論は [knowledge/efficiency.md](../knowledge/efficiency.md) に置き、本書ではMetaroom固有の問題と比較を扱う。

## 1. Git履歴から分かること

2026-12-10〜21の取得可能なコミット、現行コードと[既存レビュー](../design-review-and-history.md)から抽出した代表例。全履歴の統計的分析ではない。トークンの実測値や、各変更者の意図・因果関係を断定しない。

| 証拠 | 観測できる問題・設計上の仮説 |
| --- | --- |
| [eeeb491](https://github.com/kmmz532/metaroom/commit/eeeb49176a5ddc3310d55c3767c58f576d44a265)、[725bdb1](https://github.com/kmmz532/metaroom/commit/725bdb1baff30cfd83adb368b0b6e2906bf9cf96)：Clubroomから独立し、Room定義とPlugin Host、登録・優先Hook・Unloadを整備 | Plugin分離は有効だった。一方、文字列による横断的な登録・Hookが増えると動的な実行経路、引数、順序を静的importだけで追えない。公開契約・観測手段が必要。 |
| [1351d7f](https://github.com/kmmz532/metaroom/commit/1351d7f736b7bc6e9207fd70ebd0b24b5102a8b3)、[a79b7c0](https://github.com/kmmz532/metaroom/commit/a79b7c06e1c78fe401ab3332309104837ea67c98)：Portal追加後、別UIのWhich Shoji移動経路でゲーム初期化・座標不整合を修正 | 機能追加のたびにUI別の手順が増えると、同じ意味の操作を複数箇所で直す必要が生じる。Destinationと遷移状態を共通化する。 |
| [d7ff7e2](https://github.com/kmmz532/metaroom/commit/d7ff7e224c47fa9143aeaf79217af62ae2ca0394) → [9e48430](https://github.com/kmmz532/metaroom/commit/9e484307bd10fa4ccc516070b342bb5e8e1953d5) → [47169aa](https://github.com/kmmz532/metaroom/commit/47169aaee58312ae34b7b28c45d34b627bc0c669)：着席の高さ暫定判定から共通Spatial QueryとSurface IDへ | 別階や壁・家具の端の判定は一律の半径や高さだけで解けない。論理形状、所属、距離、操作条件を共有する。 |
| [cd0ee24](https://github.com/kmmz532/metaroom/commit/cd0ee24)：VIPソファ周辺の配置、上階手すりのminY修正 | 共通Queryだけでは誤った形状定義や設置位置を救えない。World制作時の配置・クリアランス検査と、操作可能な到達位置の可視化が必要。 |
| [282cab7](https://github.com/kmmz532/metaroom/commit/282cab7)、[84af750](https://github.com/kmmz532/metaroom/commit/84af750)、[7cbb53b](https://github.com/kmmz532/metaroom/commit/7cbb53b)：ネットワーク実習室の経営ループ、配置、購入・運搬を連続改変 | 体験の試行錯誤自体は必要。ゲームルール、物体配置、表示・入力・通信の境界が曖昧な大きいファイルでは変更時に読む量が増え、別機能まで壊し得る。 |
| [a79b7c0](https://github.com/kmmz532/metaroom/commit/a79b7c06e1c78fe401ab3332309104837ea67c98)：49ファイル（文書・テスト含む）を変更する中で、複数WorldのCanvasによる看板等を個別に移行 | 資源生成のパターンは似ていても生成元と寿命が追跡されず横断修正が必要になった。文字・描画資源の復元を共有契約にする。実機黒化の直接原因は未確定。 |

直近のcheckout (`a79b7c06` と同じコード) から数えた代理指標:

- 追跡対象の `src/` は174 JSファイル・23,894行、`sample/` は170 JSファイル・29,816行（JSのみ、依存・生成物・テストmjs等は除く）。
- `sample/plugins/night-hotel/index.js` 1,946行、`sample/rooms/ai-test-room/casino.js` 1,601行、`network-lab.js` 1,559行、`src/plugins/multiplayer/multiplayer.js` 932行、`src/player/player.js` 864行。
- 設計資料を含む `docs/HANDOFF.md` だけで81,160 UTF-8バイト・271行あった。単一日報を機械的に全読込すると現在の作業と無関係な情報まで読む。コードを縮めずとも入口を改善できる。

これらは**トークン数・実行時間・欠陥数そのものではない**。ファイルが大きいだけで問題とはしない。AIが理解に必要な依存・状態・契約を特定するまでの読込量と手戻りを別途測定する。絶対的な全体行数削減を目標にしない。

## 2. 破綻しにくい境界

| 原則 | 選ぶ構成 |
| --- | --- |
| 一つの正本 | Definition、Runtime State、Presentation、Assetを分ける。Stateごとに所有者/Authority、更新経路、保存・同期、寿命を定義。表示から状態を逆算しない。 |
| 一つの意味、一つの経路 | Console/AI/PC/Touch/Portalなどは操作要求の入口。着席や遷移の検証は共有し、表示・入力固有の処理を分離する。 |
| 変更の局所性 | 普通の関数・明示的依存から始める。跨る機能は安定した少数の公開境界へ。類似した2例だけで万能抽象を作らず、実際に共通する意味を確認する。 |
| 拡張可能だが追跡可能 | 必須動作は直接の明示API、独立した通知はEvent、第三者差替えはProvider。Hook/Guard/Filterの用途・引数・優先順と登録元を取得可能にする。 |
| 寿命の明示 | Scope（Application/Session/Area/Entity/Plugin）に資源・購読・Taskを所属させ、dispose・キャンセルを一箇所で扱う。非表示とSimulation停止を区別。 |
| 失敗を通常の契約に含む | 未知ID/Version、非同期競合、取得失敗、切断、復帰、保存失敗、再入を考慮。期限切れの結果を適用しない。外部入力に上限を設ける。 |
| 互換性と移行 | Core/標準付属Pluginの公開入口を安定させ、内部を変更しても外部変更を減らす。互換Adapterは例外。一般Plugin間は直接呼出を基本。保存・通信のVersionと正本は区別する（[互換性](compatibility.md)）。 |

論理分離は別プロセスや別フォルダーを強制しない。動的に組み替える必要が少ないなら通常の関数呼出が適切。全操作のEvent Sourcing、ECS、DIコンテナ、マイクロサービス化、全機能への汎用Registryを前提としない。

### 比較する選択肢

- 現行を維持し不足する契約だけ追加する：移行負担が小さいが、複数正本が残らないか検証する。
- 小さなドメインRuntimeを抽出してAdapterを作る：独立テスト・保存・同期が容易になる可能性がある。変換・二重更新の負荷を測る。
- ECS・物理エンジン・階層Authority等を大きく導入する：具体的な反復処理、衝突、規模の問題を単純な方式と同条件で解決できる場合に再検討。便利そうという理由だけで採用しない。

最初の候補は2番目を可動物または装置一つの垂直スライスで試し、対照として現行を残す。必要なら1番目へ戻る。

## 3. 人とAIが探しやすい開発基盤

追加候補は優先キューに従って最小版から試す。全部揃うまで開発を止めない。

| 困ること | 最小の支援 |
| --- | --- |
| 何をimportするか見つからない | 安定した公開入口、JSDoc・型定義・小さな実行例。v2では公開入口と内部/実験用アクセスを明示する。現行ワイルドカードexportsの一律維持は求めない。 |
| Hookを誰が出し、誰が変更するか不明 | Hook/Registryの契約一覧と、実行時に登録元・対象・優先順位・発火・拒否理由を確認できるInspector。全コード横断grepを常態化させない。 |
| 不具合が入力か状態か表示か不明 | Action/Transitionの相関ID、対象・条件・結果・State Version、必要時だけ短いTrace。秘密・ユーザー発言・巨大payloadは既定で記録しない。 |
| 作成したWorldを毎回手で遊ばないと分からない | 決定的なSeed、最小World、Headless論理シミュレーション、実ブラウザーのScene検査、Collider/Interaction Shape/Spawn/Surfaceの可視化。 |
| 不要なコンテキストが多い | READMEを入口に、現状・MVP・優先TASK・担当仕様を分離。HANDOFFは現在の未解決事項と関連リンクだけ。Git履歴を日報の正本にする。 |
| テストが遅い/何を走らせるか不明 | 既存 `scripts/test-affected.mjs` の依存Fingerprintを活用。動的Hook/Asset依存を取り逃がさないよう不明時は広くテスト、定期的に全量CI。失敗時は関連する証拠を返す。 |

### 開発容易性の評価方法

同じ仕様・初期コミット・テストを固定し、(1) 小物の新規Action、(2) Portal/メニューの共通Destination追加、(3) 静的看板の復元不具合、(4) 共有装置の追加、を現行と試作で比較する。AIの場合はモデル/版・ツール・キャッシュ条件を揃え、複数の独立試行を行う。人間の読みやすさも再現作業・レビューで確認。

- 成功/回帰、変更ファイル・境界の数、読んだソースと資料のバイト数、検証時間、手戻り。
- 取得できる場合のみ入力・キャッシュ入力・出力トークン、費用、時間。取得できなければ未測定とする。
- 既存APIを再利用できたか、新しい概念・暗黙のHookを増やしたか。内部実装の変更時に既存Room/Pluginの変更件数・互換Adapter数を確認する。ファイル数・行数の少なさ単独で勝者を決めない。

## 4. 性能の設計・比較

開発時のコストと実行時のコストは別。基準Worldと現行Sampleの同じシナリオを計測し、低機能設定での数値だけを比較しない。既存 `src/performance-monitor.js`、`src/plugins/debug/`、`src/redraw-budget.js` 等の測定/負荷制御をまず再利用する。

| 測定 | 記録する値 | 主要候補 |
| --- | --- | --- |
| 起動・エリア遷移・PWA復帰 | 冷/温起動、操作可能まで、初有効フレーム、最大停止 | 必要Assetだけロード、可視優先、Task分割・キャンセル |
| 描画 | フレーム時間p50/p95/p99、長いフレーム、draw calls・triangle、CPU/GPU時間（取得可能な場合） | 静的結合/インスタンス、共有、LOD、適応品質、無駄な再転送回避 |
| 空間・論理 | Query/Simulationの処理時間・回数、アクティブEntity数 | Broad Phase・Spatial Index、dirty更新、固定stepと表示更新の分離 |
| メモリ | JS heap、Texture等の推定バイト/数、キャッシュ、入退場/復帰反復時の残留増加 | 所有Scope・共有参照・上限・Dispose。GPU推定と実測を区別 |
| 通信 | 送受バイト/秒、参加時Snapshot、遅延、負荷・切断・再同期 | 単一Hostを基準に差分・Interest範囲・頻度・重複排除 |
| AI推論（任意） | モデルロード、推論レイテンシ、描画との競合、CPU/GPU/RAM | 必要時のみ起動、Worker、キャンセル、描画と予算を調整 |

過去の実測には、2026-12-18のアバターTexture 27枚の初回転送時に133〜433msの最長フレーム（5回）、分割準備後83・100ms（2回）、別の初回操作やWebRTC初期化等で長い停止が見つかった記録がある。条件はheadless Chrome・GTX 1050 Ti・1264×625。旧 [HANDOFF](https://github.com/kmmz532/metaroom/blob/a79b7c06e1c78fe401ab3332309104837ea67c98/docs/HANDOFF.md) 参照。少数試行・実機未確認であり現在の性能や保証値ではない。

初期目安は対象端末の30/60fpsで確保できる約33.3/16.7msの描画間隔だが、フレーム時間の合格値、最大停止・メモリ・通信量・同時参加数は基準計測と対応端末を決めてから確定する。値が取れない機種は未測定。最適化はCPU/GPU/ネットワークのどこが律速か測ってから選び、正しさ、品質、電池・発熱、再現性を損なわないか比較する。

性能診断の詳細な責務分担・現在の計測仕様・段階的な実装計画は[パフォーマンス診断](../performance-debugging.md)に記録する。

## 5. 考慮が不足しやすい横断事項

- 時間: monotonic/World/壁時計、休止中に進むルール、時計のずれと長時間復帰を明示。
- 座標: 単位、親子Transform、階・Surface、Avatarの見た目と身体Collider、到着Spawnの有効性を明示。
- 失敗/再入: load/enter/exit/disposeの状態機械、二重イベント、遅延完了、前エリアへの復帰と資源残留。
- 操作主体: 人間・AI・遠隔Clientが同じ身体/操作制約を受ける。知覚可能情報と内部状態を分離。
- 入力/アクセシビリティ: Focus・モーダル・タッチcancel・端末復帰、画面サイズ、操作の再割当、言語、減少モーション。
- 信頼: Pluginは同一JS実行環境なら原則同等の権限を持つ。Capability宣言だけをsandboxと呼ばない。入力・Asset・接続先を検証し、秘密・ログ・個人データを必要最小限に。
- バージョンと配布: Scopeごとの依存、互換性、キャッシュ更新・旧版混在、Snapshot Migration、非互換時の安全な拒否。
- 運営: 外部インフラ不通、ホスト離脱、容量・帯域制限、損傷した保存、削除/再取得。障害時に黒画面だけにしない。

これらを一つの巨大なFrameworkにするのではなく、必要な受入シナリオに割り当てる。[MVP](mvp.md) / [優先TASK](task.md) を参照。
