# Current State — 実装済み・部分実装・未実装

調査基準: 2026-12-21、mainの `35648bcc`。2026-12-23にcontext整理・playerプラグイン化・公開API安定性区分まで追随済み。以後の状況はソース・CIを再確認する。ここは機能カタログ全体ではなく、v2の意思決定に必要な基盤の差分を示す。

**実装あり**は現行の機能が存在するという意味。v2契約の完成、全Sampleへの適用、実機検証を意味しない。実装・検証状態は独立して記録する。

| 領域 | 現行でできること（ソース） | 部分実装・未実装のv2課題 |
| --- | --- | --- |
| 実行・World | `src/app.js`、`src/world/{objects,areas}.js`：Scene/Room/Object。移行後の `world-object.js` は個体識別・寿命、`world-runtime.js` はThree.js・DOM非依存の初期論理Runtime | 既存World全体のID・座標・状態・寿命の統一契約とLocal/Remote実行境界は未完成 |
| Plugin | `src/plugins.js`：登録、Hook/Filter/Guard/Wrap、依存順、setup、Unload・取り消し、診断（`host.diagnostics()`）。contextは担当API（ui/render/input/player）へ整理済み。`src/plugin-group.js`：PluginGroup Manifest検証、依存解決、共有Plugin参照数、導入失敗時Rollback、Group単位のUninstall | 名前とpayload、実行Scope、Provider契約、資源追跡・例外隔離・非信頼コードの扱いが部分的。PluginGroupは解決済みのローカルPlugin実体を管理する段階で、配布元・署名・Version選択・更新UIは未実装 |
| 空間・移動 | `src/player/{character,movement,spatial,sitting}.js` と移行後の `src/physics/{collision,collider-query}.js`：歩行・衝突・階段・着席・Surface Query・線分問い合わせ、人とAIで共有するCharacter | 共通の論理Collider/Transform正本、異なる形状・床・到達性の適合試験、物理方式の比較実測 |
| 操作 | `src/interaction/{actions,geometry,interaction-reach}.js` と `src/player/player-interaction.js`：代表点・明示Shape・距離・自動接近、各種操作登録。移行後は基本遮蔽を候補・接近・実行で確認 | 全対象共通の操作面、形状の所有関係、経路・寿命・Authority再検証は未完成。Shapeは一部対象に導入済み |
| 遷移 | `src/plugins/portal/`（`destinationRef`でDestination解決、失敗時は留まって理由通知）、`sample/navigation.js`（場所メニュー/再スポーン）、sample-worldのゲート到着登録 | 準備/確定/取消の共通化は場所メニュー側のみ。直接World間Handoff/Federationは別課題 |
| 状態・同期 | 共有する物の標準は `context.entities`（`src/world/entity/`、[プラグインAPI](../plugin-api.md#共有する物)）。AIテストルームを除く全機能を移行済み。`context.shared` と共有のロックは削除済み。ゲーム（night-hotel、which-shoji）はホストが進行を計算し、`SharedGame`（`EntityObject` の派生）で進行と操作を共有する。V2-05 `WorldRuntime` は型登録からの動的Object生成・破棄、個体State/Version、確定Event、ObjectGroupの親子階層・Transform・Reparent/Ungroup/Cloneを実装 | Group編集APIのWorldAction/Authority共有、Delete、他の個別State移行、送信元/権限/通信競合・再接続の統一契約は未完成 |
| 保存 | `src/prefs.js`、既存機能ごとの保存、ゲームSnapshot、`world-snapshot.js` schema v2。ObjectGroup階層・Object配置と動的Objectを含むWorldRuntime Snapshotを実装 | 基準WorldのIndexedDB Save/Export/ImportはHeadless Chromeで合格。schema v2のGroup編集を含む保存経路の専用Chrome/実機検証はこれから |
| P2P | `@metaroom/p2p` とmultiplayer Plugin：接続・参加者・アバター・共有する物の通信路 | 単一Hostでのv2 WorldAction適合、状態の復元、Host終了方針、通信劣化時の比較実測が必要。Remote Runtime、Sub-Hostは未実装 |
| Avatar | `src/avatar/`：複数形式ロード、Pose/表情、デフォルトAvatar、個別共有 | Format Providerと論理Avatar/Colliderの境界、入力上限・Placeholder・共通異常処理の整理。全形式の完全互換は未確立 |
| UI・入力 | `src/ui/`、`src/input/`、ゲームPlugin：共通メニュー・Prompt・画面・タッチ/キーボード等 | UI Host/Provider、所有者、置換/解除、Focus/タッチキャンセル、World/Platform境界の統一は未完成 |
| Presentation | `src/app.js`、`src/canvas-texture.js`、shader-readiness等：描画・品質調整・起動/部屋準備、復帰補修。Client / Player / Plugin / Scheduler / UIの `dispose()` 経路を追加 | GPU資源世代・CPUソース・論理State・Scopeの契約、Canvas/WebGL復元時の実機計測、一律の資源予算、全Pluginの資源解放適合は未完成 |
| コンテンツ/制作 | npm exports、World/Pluginのサンプル（`examples/minimal-world`）、script版（版URL付き）、既存Asset Loader、独立p2p/avatar Library。公開API安定性区分（`src/api-stability.js`）とManifest・Version適合検査 | `examples/minimal-world` が公開入口のみ（`metaroom/world` / `metaroom/plugin-host`）を使う固定fixtureで、内部importの混入はテストで弾く。A9制作者試験本番、配布時の署名・更新UIは未実施・未実装 |
| AI | sampleのMetAI、共通Characterやゲーム別ロジック | AIは実行時機能として任意。制作支援向け機械可読API・World Inspector、外部AIに依存しない制作試験は未完成 |

参照: [現行API](../plugin-api.md)、[現行Runtime](../world-runtime.md)、[実装設計レビュー](../design-review-and-history.md)。これらは現行の証拠であり、採用するv2方式ではない。

## 検証の現状

- V2-06の実装コミット `8967498` はNode回帰テスト・Lint・Sampleビルド・GitHub Actions [50747510942](https://github.com/kmmz532/metaroom/actions/runs/50747510942) の成功を確認。WorldAction契約整理後の `35648bcc` は専用Chrome CI [50749078945](https://github.com/kmmz532/metaroom/actions/runs/50749078945) が成功。実際のIndexedDB、保存・Export/Import、再起動、複数タブ競合、Canvasラベル・Colliderの復元、破損保存の保持を確認。ソフトウェアWebGLによる基準Worldの検証であり、実機・全Sampleへの移行・実通信は別。
- PWA文字黒化の根本原因の再現と解消はAndroid/iOS実機で未確認。描画再転送の補修を原因確定とみなさない。
- 既存のP2Pやブラウザー試験の記録は存在するが、この基準時点の全操作・実機・ネットワーク障害を網羅した試験ではない。
- 起動・描画・生成等の過去計測はあるが、v2基準Worldの比較値、メモリ上限、通信予算、制作時トークン・手戻りの統一測定はない。
- [MVP](mvp.md) のシナリオはまだ合格判定していない。実装を再利用することと、受入条件を満たしていることは別。

次の実行可能な作業は [task.md](task.md) の優先キューに置く。日々の変更履歴を表に追加せず、境界または判定が変わったときだけ更新する。
