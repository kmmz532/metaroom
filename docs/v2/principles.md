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

## 4. オブジェクト指向を基本に、必要な方式を組み合わせる

MetaRoomはオブジェクト指向を避けることを目標にしない。World、Room、Entity、Avatar、Door、Chairなど、ドメイン上の概念と対応するクラスを基本的な表現方法とし、状態と振る舞いを近くに置くことで理解・変更しやすくする。

ただし、全てを継承階層やクラスに押し込まない。静的な定義、単純な値、ネットワーク契約、多数のオブジェクトを横断する処理などは、データ構造や専用処理の方が適切な場合がある。

- 継承は安定した「種類」の共通責務に使う。
- Component / Capability は、複数の型で組み合わせる独立した機能が必要な場合に限る。
- System的な横断処理は、Entityごとに分散させるより明快・効率的な場合に使う。
- ECS全面採用や巨大なクラス階層を先に決めない。
- 性能は設計スタイルの名前ではなく、実体化数・更新対象数・メモリ・割り当て・描画・同期負荷を測って判断する。

## 5. 抽象化を増やす条件

通常のクラス・関数・データ構造で十分なら、それを使う。抽象化そのものを目的にしない。

| 手段 | 採用する理由 |
| --- | --- |
| 継承 | 「何の種類か」を表し、安定した共通責務を共有する |
| Interface | 複数の実装を共通境界で扱う必要がある |
| Component | 独立した状態・設定・機能を、複数の型で組み合わせる価値がある |
| System | 複数の Object / Entity を横断する処理がある |
| Registry | 実行時に型・拡張を登録・発見する必要がある |

小さなフラグやメソッドを全て Component にしない。Component ごとに Interface を一つずつ作らない。差し替えのない単一実装に、将来の可能性だけを理由として Interface を導入しない。

## 6. データ契約を言語非依存にする

RemoteWorldServer と異なる言語のクライアントが共有するデータに、JavaScript クラス、TypeScript Interface、Three.js Object3D を持ち込まない。

ID、型 ID、Schema Version、Transform、Command、Event、Snapshot など、通信・保存が必要なものを明示的なデータ契約として定義する。内部実装のクラス設計とネットワーク schema は別物である。

## 7. 意味的・決定的な状態を優先して同期する

通信では、毎フレームの低水準データを送る前に、送受信側で再現できる意味的な状態や決定的な生成条件を使えないか検討する。

- 共通エモート・アニメーションは、ID、Version、開始時刻、パラメータ等で再生する。
- まばたき等の細かなランダム動作は、共有Seedと同じ生成規則から各Clientで再現し、イベントごとの通信を省ける可能性がある。
- カスタムアニメーションでは、用途に応じてボーンTransform、表情値、IKターゲット等のパーツ状態を同期する。これを単なる例外的なフォールバックとは位置付けない。
- Seedだけで再現性が保証されるわけではない。PRNG、Version、時間基準、値の変換規則を言語非依存に定義する。
- ゲームルール上の乱数はAuthorityが確定する。見た目の決定的生成と、ゲーム結果の権威的な確定を混同しない。

状態の確定者（Authority）と、状態をどの表現で配信するかは別の問題である。P2P、ホスト型、Remote Runtimeで同じ考え方を利用できる。詳細は [replication-and-presentation.md](replication-and-presentation.md) を参照。

## 8. 拡張性と複雑さのバランス

- 最初から ECS、マイクロサービス、イベントソーシングを全面採用しない。
- 一つの機能を選び、状態所有者と変更経路を明確にしてから境界を抽出する。
- 現行 Registry / Hooks / Shared States / Character / Spatial Query / Simulation Clock / P2P を活かせるか検討する。
- Pluginは公開APIを第一選択とし、必要に応じてRuntime Extensionを用意する。
- Mixin-likeな内部処理への介入は高度な候補とし、互換性・競合・権限のリスクを管理する。
- 互換性のない破壊的変更は、移行手順と影響範囲を明示する。
- 現行実装の変更容易性と、外部Plugin APIの安定性を分けて考える。

詳細は [extensions.md](extensions.md) を参照。


## 9. Coreを最小限に保ち、機能はPluginへ

MetaRoomに必要な機能であることと、Coreに実装すべき機能であることを区別する。CoreはWorld Runtime、論理状態、Command / Authority、Protocol、Plugin Host、Asset / Resource Lifecycle等の共通基盤に集中し、ソーシャル、管理UI、アバター管理、更新管理、バックアップ等は原則としてPluginや外部サービスで提供できるようにする。

- CoreはWorldを実行し、Pluginを安全に接続するための最低限を担う。
- Pluginが提供するAPIを他Pluginが明示的な依存関係を通じて利用できるようにする。
- Plugin Packは複数Pluginの配布・導入・更新・削除の単位であり、実行単位とは区別する。
- Directory、認証、配布、永続化、Relay等の外部サービスを必須にせず、独自運営・ローカル運用を可能にする。
- Plugin停止・削除時にも、Coreや他Plugin、保存データを不必要に破壊しない。

CoreとPluginの責務一覧、現行実装との照合は [core-boundaries.md](core-boundaries.md) を参照。
