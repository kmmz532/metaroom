# src ディレクトリ構成

## 1. 目的と現状

`src/` の責務をドメイン別に整理し、Client、World Runtime、Network、Plugin、Platformの境界を明確にする。Minecraft Java Edition / Paperのように、World、Entity、Network、Clientなどのドメインごとに実装を整理する。

2026-12-20時点のmainブランチ：
- `src/` は243ファイル。
- `src/plugins/` は134ファイル。
- `src/` 直下は26ファイル。
- `src/player/player.js` は865行、`src/plugins/avatar-loader/loader.js` は757行。
- `avatar/`、`player/`、`ui/`、`input/`、`multiplayer/`、`world/` 等は既に存在するが、責務境界は未整理。

Plugin Hostと個々のPlugin実装は分ける。現在のPlugin全てをCore必須として扱わず、標準Plugin、公式Plugin Pack、Community / Sample、実験用途を棚卸しする。

`sample/` はコンテンツを見つけやすい現在の構成を基本的に維持し、この文書の再編対象は主にアプリケーション本体の `src/` とする。

## 2. 参考にする構成原則

ドメイン単位で責務をまとめ、ClientとRuntimeの依存方向を明確にする。

- World処理はWorld、Entity処理はEntity、通信はNetworkへ配置する。
- 描画・入力と状態確定・Simulationを区別する。
- ClientとRuntimeで共有する定義・計算を重複実装しない。
- Plugin向け公開APIとCore内部実装を分ける。
- World、Avatar、Asset等のコンテンツと実行コードを分ける。

## 3. 構成案

これは移行時の候補構成。全ディレクトリを一度に作らず、責務が必要になった領域から導入する。

~~~text
src/
├── app/                  # 起動・依存の組み立て・終了
├── core/                 # Plugin Host、Registry、Hooks、共通基盤
├── world/                # World / Room / Area / Object / Portal
├── entity/               # Entity、Character等の論理モデル
├── player/               # プレイヤー制御と操作主体
├── avatar/               # Avatarデータ、Rig、Pose、Animation Runtime
├── physics/              # Collision、Character Controller、Physics Adapter
├── simulation/           # Tick、WorldAction適用、Simulation
├── network/              # Protocol、Replication、Session、Transport
├── client/
│   ├── rendering/         # Three.js、Shader、描画最適化
│   ├── input/             # Keyboard、Mouse、Touch、Gamepad
│   ├── ui/                # Menu、Dialog、通知
│   └── audio/             # 音声再生・空間音響
├── platform/              # Browser、PWA、Storage等の環境依存実装
├── interaction/           # 操作候補・操作要求の共通モデル
├── plugins/               # Core配布に含めると決めたPlugin
├── i18n/                  # 翻訳・ロケール
└── shared/                # 複数ドメインで本当に共有する小さな処理
~~~

### 主な境界

| 領域 | 主な責務 |
| --- | --- |
| `app/` | 起動順序とアプリの組み立て |
| `core/` | Plugin Host、Lifecycle、共通契約 |
| `world/`・`entity/` | Three.jsに依存しない論理モデル |
| `player/`・`avatar/` | プレイヤー操作とAvatar Runtime |
| `physics/`・`simulation/` | 空間判定、物理、Tick、状態更新 |
| `network/` | 言語非依存Protocol、Session、Replication、Transport |
| `client/` | 描画・入力・UI・音声 |
| `platform/` | Browser API、IndexedDB、PWA等 |
| `plugins/` | 個別機能のPlugin実装 |

`shared/` は分類先が決まらないコードの置き場にしない。小規模な機能をフォルダーや抽象層へ過度に分割しない。

移行済み: 汎用のCollider形状・接触解決は `src/physics/collision.js` に配置する。Player、AI、ボール、家具移動などから直接利用し、Player固有の移動制御は `src/player/movement.js` に残す。旧配置向けの転送ファイルは追加せず、同じリポジトリ内の呼び出し元を移行した。

線分問い合わせは同じディレクトリの `ColliderQuery`、操作点・距離・遮蔽条件は `src/interaction/interaction-reach.js` の `InteractionReach` が担当する。Actor・UI・入力の所有者は従来のPlayer側に残す。配置個体のIDと寿命・資源所属は `src/world/world-object.js` が扱い、表示生成・Trait適用は `src/world/objects.js` に残す。V2-05の `src/world/world-runtime.js` は論理State・WorldAction・Version・Eventを所有する。純粋なデータ検証・Snapshot形式は `src/world/world-data.js`・`world-snapshot.js`、IndexedDBの保存実装は `src/platform/world-snapshot-store.js` に分離する。扉固有ルールは基準Worldの `device-state.js` に置き、表示は `world.js` でStateから構築する。

## 4. Client / Runtime / Server

- **Client**：入力、表示、UI、ローカル予測。
- **World Runtime**：Worldの状態とルールを進める実行環境。ブラウザー内にも配置できる。
- **Authority**：特定の状態・WorldActionの最終確定者。
- **RemoteWorldServer**：World Runtimeを別プロセス・別マシンで実行する構成。

LocalWorldServerがブラウザー内で動くため、`server/` を「別マシン上のコード」という意味だけで使わない。Runtime共通処理は `world/`・`simulation/` に配置し、Browser固有処理を `client/`・`platform/` に分ける。Go製ServerをJavaScriptの `src/server/` に含めるかは別途判断する。

## 5. Plugin実装の分類

現在の `src/plugins/` を棚卸しし、次のいずれかに分類する。

- **Core基盤**：Plugin HostやLifecycle。配置先は `core/`。
- **標準Plugin**：基本配布に含める機能。
- **公式Plugin Pack**：公式提供だが任意導入する機能。
- **Community / Sample Plugin**：利用者・制作者が別途導入するもの。
- **実験用Plugin**：本番配布を前提としないもの。

個々のPluginをどこへ移すかは一括決定しない。現行 `package.json` の `exports` にある `./plugins/*` 等を確認し、v2では公開入口から内部配置への依存を減らす。互換Entry Pointを増やすより公開入口自体を維持し、内部移動をそこに閉じ込める（[互換性方針](compatibility.md)）。

## 6. 移行方針

各実装段階でTest、Lint、Buildを実行する。ファイル移動だけの変更とロジック変更は分ける。以下は責務別の移行候補であり、実行順は [task.md](task.md) を正本とする。まず小さな垂直スライスで変更範囲・依存・性能を比較する。

1. **Inventory**：選んだ機能のファイル責務、依存方向、公開Export、テスト、Hookの動的依存と状態正本を調べる。全体の一覧化は必要性に応じて行う。
2. **Boundary**：Core / Client / Runtime / Plugin / Platformの境界を決める。
3. **Low-risk move**：i18n、PWA、描画補助など依存が少ない領域から移動。
4. **Core extraction**：Plugin HostとPlugin実装を分離。
5. **World / Entity / Player**：状態所有者と変更経路を確認して段階的に整理。
6. **Network / Simulation**：Protocol、Replication、Simulationを分離。
7. **Compatibility**：公開Import、Sample、外部Pluginの互換性を確認。

## 7. 最初に棚卸しする対象

1. `src/` 直下26ファイルの責務・配置先。
2. `src/plugins/` 134ファイルの用途・依存・権限・配布区分。
3. `src/player/player.js` の入力、移動、着席、視点、Avatar連携。
4. `src/plugins/avatar-loader/loader.js` の形式解析、変換、Runtime、表示。
5. `src/multiplayer/` と `src/plugins/multiplayer/` の境界。
6. `src/world/` の論理データとThree.js表示の境界。
7. Import依存グラフ、循環依存、公開パス。

## 8. 未決定事項

- `client/` と `platform/browser/` の境界
- `entity/` と `avatar/` の分担
- `player/` と `client/player/` の配置
- `simulation/` と `world/runtime/` の配置
- 標準Pluginを別Packageに分離するか
- Go製RemoteWorldServerをMonorepoに含めるか
- 既存公開Import Pathの互換期間
