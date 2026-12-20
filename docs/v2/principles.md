# v2 設計原則

## 1. 目指すもの

MetaRoom v2 は、単一の公式ワールドに全てを集める仕組みではなく、利用者がワールドを作り、公開し、運営し、他の人が接続できる基盤を目指す。

- ブラウザー単体でワールドを実行できる。
- 個人・コミュニティ・組織が独自のワールドやサーバーを運営できる。
- サーバー実装は Go、Rust、JavaScript など特定言語に限定しない。
- P2P、ローカル実行、リモートサーバーを用途に応じて組み合わせられる。
- ワールド、アバター、プラグイン、アセットをコア本体から独立して配布できる。

## 2. 現状と将来を混同しない

現在の MetaRoom は Three.js 中心のクライアント実装、ObjectType / ObjectTrait、Room / Area 登録、Character 生成、Plugin Host、P2P 同期などで構成される。

v2 で検討する WorldObject / Entity / Component Runtime / ObjectGroup / LocalWorldServer 等は、現時点で存在する API として扱わない。現行機能の責務と状態所有者を調べ、必要な部分から移行する。

## 3. 責務を分ける

- **Client Runtime**：描画、入力、UI、音声、カメラ、アバター表現。
- **World Runtime**：論理状態、ゲームルール、操作検証、シミュレーション、保存対象。
- **Transport**：P2P、WebSocket 等の通信方式。
- **Content System**：ワールド、アセット、アバター、プラグインの発見・取得・検証・ロード。
- **Presentation**：論理状態を Three.js 等で表現するクライアント側処理。

論理状態の正本を表示用 Object3D に置かない。描画を停止・再生成しても、ワールド状態を復元できる形を目指す。

## 4. 抽象化を増やす条件

通常のクラス・関数・データ構造で十分なら、それを使う。抽象化そのものを目的にしない。

| 手段 | 採用する理由 |
| --- | --- |
| 継承 | 「何の種類か」を表し、安定した共通責務を共有する |
| Interface | 複数の実装を共通境界で扱う必要がある |
| Component | 独立した状態・設定・機能を、複数の型で組み合わせる価値がある |
| System | 複数の Object / Entity を横断する処理がある |
| Registry | 実行時に型・拡張を登録・発見する必要がある |

小さなフラグやメソッドを全て Component にしない。Component ごとに Interface を一つずつ作らない。差し替えのない単一実装に、将来の可能性だけを理由として Interface を導入しない。

## 5. データ契約を言語非依存にする

RemoteWorldServer と異なる言語のクライアントが共有するデータに、JavaScript クラス、TypeScript Interface、Three.js Object3D を持ち込まない。

ID、型 ID、Schema Version、Transform、Command、Event、Snapshot など、通信・保存が必要なものを明示的なデータ契約として定義する。内部実装のクラス設計とネットワーク schema は別物である。

## 6. 拡張性と複雑さのバランス

- 最初から ECS、マイクロサービス、イベントソーシングを全面採用しない。
- 一つの機能を選び、状態所有者と変更経路を明確にしてから境界を抽出する。
- 現行 Registry / Hooks / Shared States / Character / Spatial Query / P2P を活かせるか検討する。
- 互換性のない破壊的変更は、移行手順と影響範囲を明示する。
- 性能は抽象化の数ではなく、ロード数、実体化数、更新対象数、描画・同期負荷で評価する。
