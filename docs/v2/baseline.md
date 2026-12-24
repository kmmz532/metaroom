# v2 Baseline 1 — 現行APIによる基準World

2026-12-21、[直前のmain](https://github.com/kmmz532/metaroom/commit/aaabfd3de06ec285466d9d3023b7a8b136a37f5a) の実装を基準にし、座席の高さ変換のみ修正した状態で計測した。結果は比較用の初回記録であり、v2 MVP完了や実機性能の保証ではない。

## 再現

[experiments/v2-baseline](../../experiments/v2-baseline/README.md) に通常Sampleから独立したWorldを置いた。43 Collider・32 Surface・上下階で同じXZの2座席（lab）、30段の階段、別Room、静的Portalラベル、動的看板、小型スイッチ、可動箱、開閉扉を含む。定位置のProbeとSeed付きの測定順序を使用する。外部アセット・AI推論・P2P通信は不要。

`npm run v2:baseline`（Node）、`npm run v2:baseline:serve`（ブラウザー）、`node --test test/v2-baseline.test.mjs`（回帰）。詳細は上の起動手順。生成物や計測ログの全量をGit管理しない。

## 現行の受入結果

| ID | 今回確認したこと | 次に必要なこと |
| --- | --- | --- |
| A1 | 同じXZの上下階の床・座席を識別、デッキ下の通路、壁衝突、低天井のジャンプ制限、30段の階段の通常歩行での上り下りをNodeで確認。 | 上下階移動と座席選択はHeadless Chromeで合格。実際のアニメーションの見た目は未確認。 |
| A2 | 大型板の端から選択・実行、遠い位置での非表示、箱の表示/Collider更新、壁越しスイッチの非表示と正面での実行をNodeで確認。 | 操作候補表示・遮蔽・自動接近・タッチ（エミュレーション）はHeadless Chromeで合格。到達姿勢と実機は未確認。 |
| A3 | 現行Portalで往復、移動中の重複拒否、Room表示切替、Spawn向きの確認。 | ToolbarとPortalの到着一致・連打はHeadless Chromeで合格。ロード失敗・取消・遷移の原子性は未検証。 |
| A4/A5 | 既存SharedStatesでboolean検証・適用・表示/衝突更新。その後、論理WorldAction・独立の状態所有・Snapshot保存（V2-05/06）を実装しNode・Headless Chromeで確認。 | 移行費用と既存Stateの置換範囲は未検証。 |
| A6 | 2タブ（BroadcastChannel）とmultiplayer経由の途中参加・収束・Host離脱・再参加をNodeで確認。実機スマホ2台で扉開閉の同期を確認済み（2026-12-21）。 | 実ブラウザ2タブ、競合・順序の負荷条件は未検証。 |
| A7 | 静的CPU画素/動的Canvasラベルをブラウザーfixtureに用意。ビルド成功。 | WebGL Context Lossからの文字・入力の復帰はHeadless Chromeで合格。実際のバックグラウンド復帰・端末PWA検証は未実施。 |
| A8/A9/A10 | Plugin停止で共有StateとAction登録が解除され、不正型・未知ID・stale revisionを拒否する。公開入口のみの最小World fixtureと、公開docsだけの制作者試験（早期スモークと2026-12-24再実施）で詰まった点は修正済み。 | 制作者試験の再試験、全資源解放、巨大/不正入力の網羅は未検証。 |

初回の回帰は6成功・2TODO（階段・壁越し）だった。どちらも修正済みで、現在はTODOなしで合格する（下の2026-12-24再実行）。

### 現行の境界（fixtureに関係するもの）

- World定義とCollider: `experiments/v2-baseline/world.js` → `src/world/areas.js` → Spatial/Movement。表示とCollider形状の同期はfixture側の責任。
- 操作: Plugin Hostの `interactable` → `src/player/player-interaction.js` → `actions.js` / `geometry.js` → run()/Shape・Player位置。座席候補はSpatial Queryも利用する。
- **座席高さの不一致**: 座席が持つ `seatY` を候補距離計算が読まず、`y` が無いと0扱い。共通座標読取が `seatY` を尊重するよう変更した。別の座席表現を追加するのでなく、同じ契約を利用する。
- 動く装置: Plugin内の共有値 → SharedStates read/apply/validate → door mesh/collider更新。初回計測時の経路であり、V2-05以降は `WorldRuntime` の論理Stateから表示を構築する。
- Portal: 移動先の宣言は各Roomの `portals.js`、解決はportalプラグイン、到着の契約はDestination（`src/world/destination.js`）。Sampleの場所メニュー/再スポーンも `sample/navigation.js` 経由で同じDestinationを使う。Portal本体の歩行遷移は別経路。詳細は [world-navigation.md](world-navigation.md)。

## 初回計測

Node v24.24.0 / Linux x64 / Intel Xeon Platinum 8573C（共有環境、ほぼ同時に全テストを実行したため負荷変動あり）。Seed 20261221、10,000 Queryを2回Warmup後、7回測定。位置セットとchecksum加算も含む。単位は1処理あたりのμs。GPU/レンダー・ブラウザー・実ネットワークは測っていない。

| Query | 中央値 | min–max |
| --- | ---: | ---: |
| Surface | 0.405 | 0.372–0.663 |
| Action | 3.743 | 3.260–4.010 |
| Collision | 1.298 | 1.121–1.638 |
| Action + 遠方100登録 | 11.085 | 10.415–11.636 |
| Action + 遠方500登録 | 46.531 | 43.298–52.509 |

遠方登録はSceneに追加せず、既存Registryに返すActionだけ追加して走査コストを分離する。選択結果checksumは各場合で8,571と一致。選択器は全登録のaction()を呼ぶため、無関係な登録が増えても走査する。大規模WorldではSpatial/Roomで絞る余地があるが、この小さい値だけで性能律速・特定方式の優位性は断定しない。登録の更新負荷/メモリ・実Frameで比較する。

独立fixtureのVite既定構成では初期JS約1,067kB（gzip約312kB）、CSS約36kB。ボックスアバターであってもCoreと既存Avatar Loaderの静的依存が残る。これはローカルの生成物サイズであり実際の転送量・初期ロード時間ではない。現在のSampleビルドは別設定でチャンク分割しているため直接比較しない。

## v2移行開始 — V2-03

mainで操作選択の直接操作優先を実装し、Movementの旧支持面問い合わせをSpatial Queryに統一した。中心が次の段へ到達する前に足が接地できる範囲（既存STEP_REACHを上限とする）を歩行時だけ使用する。床ID・座席・空中の接地判定とは区別し、段差の最大上昇量は維持する。円形支持面の開いた中央も支持面として扱わない。通常歩行で30段の階段を上り、同じ経路で地上に戻る回帰を合格させた。基準Worldの形状・期待する到達高さを変更していない。

同じ環境・Seed/Probeで保存時点の `v1` と変更後を各7回測定（Node v24.24.0、共有Xeon環境、各10,000問い合わせ、単位は中央値μs/処理）。

| Query | v1 | 変更後 |
| --- | ---: | ---: |
| Surface | 0.221 | 0.333 |
| Action | 2.133 | 2.413 |
| Collision | 0.574 | 0.812 |
| Action + 遠方100 | 9.321 | 11.842 |
| Action + 遠方500 | 46.211 | 38.892 |

全Queryのchecksumは一致。階段の最終高さは0mから3mになった。変更していないCollisionの測定にも負荷変動があり、この結果から高速化や実機上の性能差は断定しない。関連テスト39合格、既知TODO1（壁越し操作）のまま。実機の階段の見え方・操作感・より急な階段・斜面は別途検証する。

## V2-03 — 遮蔽と接近時の再検証

論理Colliderの線分問い合わせを `ColliderQuery`、Actorと操作面の距離・遮蔽を `InteractionReach` として分離した。基準Worldの壁越しスイッチ回帰を合格に変更し、正面では従来どおり実行できることを確認した。移動する障害物や候補差し替えを含む関連Nodeテスト75件が合格（ローカルで取得した関連ファイルの範囲）。点アンカーの内部許容は所有者の明示までの暫定規則であり、Authority・実機は未検証。

直前の遮蔽導入前と同じfixture、Seed、10,000 Query・7回（中央値μs/処理）。

| Query | 導入前 | 導入後 |
| --- | ---: | ---: |
| Surface | 0.473 | 0.245 |
| Action | 2.676 | 2.627 |
| Collision | 1.213 | 0.568 |
| Action + 遠方100 | 18.066 | 10.379 |
| Action + 遠方500 | 73.157 | 47.156 |

Surface/Collisionのchecksumは一致。Actionのchecksumは8571から7154へ変化し、定点Probeでは壁越しスイッチのみが非表示になった。未変更の処理にも大きな測定差があるため、性能改善とは判定しない。Collider/Action数の増加に対する処理量の比較と実Frame計測が必要。

## V2-05 — 論理StateとWorldActionのLocal proof

当時の記録。`WorldRuntime` は2026-12-24に廃止し、扉は `context.entities` へ移行した。以後のdoorActionは、規則の実行・差分の検出・表示の反映を含む1刻みの時間を計測する。

基準扉で `WorldRuntime` と型固有の `device-state.js` を導入し、表示側の `open` 変数を削除した。Pluginのboard/switch/door操作はWorldActionを発行し、既存SharedStatesのboolean更新も同じWorldActionへ接続する。論理StateとVersion、検証、確定EventはThree.js/DOMなしでテストできる。表示を破棄し、表示がない状態でWorldActionを実行して再構築すると、扉の可視性とColliderの有無が論理Stateに一致する。基準箱の移動や既存ゲームの個別Stateは未移行。

前後の直接toggleを同じNode環境で比較した（1万操作×7回、2回Warmup、前後を交互に計測。描画フレーム・GPU・ネットワークなし）。中央値は旧 `setOpen(!isOpen())` が0.029μs、新しいWorldAction + 検証 + Event + 同じ表示反映が0.736μs（両者のchecksum 5000）。両者の契約は異なるため、純粋な高速化比較ではない。実行コストは増えたが、局所的なWorldActionの測定のみであり実機の負荷は未評価。再現用の `v2:baseline` にdoorActionの計測（旧名称doorCommand）を追加した。

## 次の設計比較

1. V2-03: 床・Collider・操作Shapeの真の境界を確認。基準階段の上り下りは解消したが、固定ステップ/支持面・上り可能性の共通判定、異なる段形状やrampの比較を行い、手すり・落下・壁通過を回帰検証する。
2. V2-03: 壁越し操作の基本回帰、管理済みObjectと登録解除の寿命確認は合格。到達可能なApproach Pose、未管理対象の移動・差し替えを別途検証する。
3. V2-02: 遠方ActionのRoom/Spatial絞り込みを、直接走査と同じ位置・対象・結果checksumで比較する。採用前に動的な対象・登録解除・優先順位・例外的な遠隔操作の正しさと更新コストを測る。
4. 実機と実ブラウザー計測、PWAとネットワークを分けて実施。新規コンテキストの制作者実験、トークン/読込量の測定も未実施。

失敗を隠さず、基準Worldの期待を変更して改善を見せかけない。仕様の変更が必要ならfixture Versionを更新し、新旧を比較できるようにする。

## V2-06 — Snapshotの保存と復元

- 基準扉のSaveでIndexedDBに確定状態を保存し、次回起動時に表示生成より前に読み込む。ExportはJSONファイルを生成する。Importは新規Runtimeで検証し、置換確認後に保存・再起動する。
- Nodeの別World・基準扉でJSON往復、版の保持、全件検証、破損/非互換の拒否、再構築を確認。保存層はトランザクションのテストダブルで確認した。
- 実ブラウザーでの受入: 扉を開いてSave→再読み込み→扉の表示・Collider・Versionを確認。Export→扉変更→Import→再起動を確認。破損JSON・異なる定義版をImportして既存保存が保持されること、2タブで古い保存版の上書きが拒否されることを確認する。専用の `Verify v2 World snapshot in Chrome` CIでこれらを自動検証する（[実行手順](../../experiments/v2-baseline/README.md)）。コミット `35648bcc` の [Chrome CI 50749078945](https://github.com/kmmz532/metaroom/actions/runs/50749078945) で合格。Canvasラベルの再構築、Importの取消、破損保存の上書き防止も確認した。Headless Chromeのソフトウェア描画と実機・GPUの検証は区別する。

## 2026-12-24 再実行（V2-01証拠の更新）

現在のmain（`d94e758`）で基準Worldを再実行した。fixtureの形状・Seed（20261221）・Probeは初回と同じで、期待値は変更していない。

- `node --test test/v2-baseline.test.mjs test/v2-baseline-sharing.test.mjs test/world-runtime.test.mjs`: 20件合格、TODO・skipなし。上下階の座席識別、階段の上り下り、壁越し操作の遮蔽、Portal往復、表示の破棄・再構築、2タブ/P2P形の途中参加・収束・Host離脱・再参加、WorldActionの拒否を含む。
- `node experiments/v2-baseline/benchmark.mjs`（Node v24.22.1 / Linux x64 / AMD EPYC 9D25、10,000 Query×7回、中央値μs/処理）: Surface 0.306、Action 3.780、Collision 0.799、doorAction 2.037、Action+遠方100登録 12.101、Action+遠方500登録 45.855。checksumはAction系7154（壁越しスイッチ非表示を反映）、doorAction 5000、階段の最終高さ3m。初回とCPUが違うため、速度の前後比較には使わない。
- 配信中の基準World（`https://kmmz.jp/metaroom/test/`）は200で到達可能。同じコミットのCIとPagesデプロイは成功。

## 2026-12-24 実入力での検証（Headless Chrome）

`scripts/verify-baseline-play-browser.mjs` で本番ビルドをキー・マウス・タッチ（エミュレーション）で操作し、A1・A2・A3・A7の各シナリオが合格した。開始位置の設定と結果の読み取りのみデバッグ用の入口を利用する。

- A1: 階段の上り下り、上下階それぞれの座席への着席と起立。
- A2: 距離と壁による操作候補の表示・非表示、キーとタッチでの実行、自動接近後の実行。
- A3: Portalとメニューの到着位置・向きの一致、連打後の移動。
- A7: Context Loss中に変更した動的文字と静的文字の復元を画像で比較。喪失中に離したキーの残留がないこと。ページの非表示は `visibilitychange` の模擬による。

この検証で、Portalの看板が裏向きで鏡文字になる不具合を発見し、修正した。

同日、次のシナリオを追加し、合格した。

- A2: 自動接近中に対象が近づける距離の外へ動いた場合と、装置のPluginが外れた場合の中止。
- A3: 移動先の解決が失敗した場合の通知、その場での移動継続、修復後の再試行。
- A5（`scripts/verify-world-snapshot-browser.mjs`）: 書き込みの例外とトランザクション中断での既存保存の保持と再試行、増減する物とまとまりの再読込・Importによる置換。
- A6（同一PCのChrome 2画面、実P2P、手動実行）: 退出後と再読込後の再参加、回線切断からの自動復帰（約1.6秒）、Hostが保存内容から再開した部屋への参加で状態が一致。

追加にあたり次の不具合を修正した。出入口の演出や移動先の指定が例外を出すと操作不能になる。準備が終わらない移動を取り消しても次の移動ができない。移動の失敗が利用者に通知されない。遠くへ動いた対象を最長15秒追い続ける。

未検証のまま残るもの: 実際のバックグラウンド復帰と画面ロック、実機の操作・性能。ソフトウェア描画での合格をもってこれらを合格とはしない。

## 制作者試験（A9）

2026-12-24に、設計を知らないAI 2体へ公開文書だけを渡し、別Worldを作らせた。実際の制作者による試験ではない。

| 対象 | 結果 |
|---|---|
| npm版（2部屋、蛇口、じょうろ、増減する鉢植え、P2P、保存） | 要件10件を確認。ただし出入口の定義だけは本体のソースを参照した。バグ13件 |
| script版（カフェ、照明、注文、カップ、P2P） | 起動、着席、共有、途中参加を確認。看板の表示、カップの追従、portalは未達。バグ4件 |

失敗の多くは、エラーを出さずに動かない箇所で発生した。

| 原因 | 対応 |
|---|---|
| `entities.place` が配列の位置を無視して原点に置く。`components` や出入口の誤りを無視する | 位置は3つの書き方を受け付け、読めない値・誤った部品・未知の項目・出入口の不足はエラーにする |
| 案内のボタン、上部バーの「マルチ」、文言を制作者が用意する必要がある | 要素がなければ作成し、上部バーと言語ファイルはプラグインが自動で使用する |
| `portal` の接続と項目が文書にない | プレイヤーとの接続を `createPlayer` から取得する。例と項目の表を追加した。script版では `Metaroom.portalPlugin` を使用できる |
| `addFloor({ size: [10, 10] })` の奥行きが1 mになる | `[幅, 奥行き]` を受け付ける |
| 「読み込み中」が消えない | 表示を消す前に描画ループが休止していた。消すまで継続する |
| 参加者が近くにいると物を操作できない | 参加者の設定は、ほかに操作がない場合だけ案内する |
| `file://` でプラグインを読めない | `plugins` にプラグインそのものを渡せるようにした。`scripts/verify-script-tag-browser.mjs` で起動・操作・途中参加・共有を検査する |
| npm版の始め方、規則のテスト方法、部品の使い方が文書にない | 雛形（`examples/minimal-world`）と文書を追加した。雛形はリポジトリ外での導入・ビルド・起動を確認した |
| 1つの物に複数の操作があると、先に書いた1つだけを案内する | 一覧で案内し、Qキー・RBボタン・タップで選択する |
| `Holdable` を置くと、手の高さに残る | 足元の高さに置く。`surface` で高さを指定できる |

### 再試験

同日、修正後の公開文書だけを別のAI 2体へ渡し、新しいWorldを作らせた。1回目と同じく、実際の制作者による試験ではない。題材が異なるため、件数は厳密な比較に使用しない。

| 対象 | 結果 |
|---|---|
| npm版（温室と倉庫、蛇口、じょうろ、増減する鉢植え、P2P、保存） | 本体のソースを参照せずに完成。要件10件のうち、着席だけは近い位置に限られた。バグ11件 |
| script版（図書室と書庫、照明、本、看板、P2P） | 前回未達の看板、持つ動作、部屋の移動を達成。バグ3件 |

本体の不具合は表の上2件で、ほかは文書の不足による。バグの多くは制作者側のコードと確認スクリプトにあった。

| 原因 | 対応 |
|---|---|
| 「座る」の案内は1.5 mまで表示されるが、着席は0.9 m以内だけを受け付け、何も通知しない | 座れる距離まで歩いてから座る。npm版のWorldで、1.08〜1.44 mからの着席を実ブラウザーで確認した |
| 参加者が物を持った状態の保存内容を復元すると、不在の参加者が持ったままとなり、誰も持てない | 復元時にいない参加者は退出したものとして扱う（`test/entity-hostile.test.mjs`） |
| 座れる物を置く手順、`createObjects` の当たり判定をプレイヤーへ渡す手順（渡さないと無言で通り抜ける）、座席の形、既定のキー、案内する高さの範囲が文書にない | 例と一覧を追加した |
| 参加者の画面で保存すると、退出後に自分の保存内容をHostの状態で上書きする | 保存と復元の例を追加した |
| 規則から物の一覧を取得する方法、部品の状態の読み方、ルームの作成方法と接続状態の取得方法が文書にない | 説明を追加した |
