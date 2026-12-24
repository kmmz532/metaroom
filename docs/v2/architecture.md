# v2 全体アーキテクチャ

## 目的

Clientの表示・入力と、Worldの論理状態・ルールを分離する。ブラウザー内で完結するLocal実行を基本にしつつ、必要なWorldはP2P参加者や独立したRemote Serverへ処理を委ねられる構成を目指す。

初期実装は同一プロセス内で責務を分け、運用上の必要が出た境界からPackageやProcessを分離する。実装順はディレクトリ別ではなく [MVP](mvp.md) の垂直スライスを優先する。比較と移行コストは [開発容易性・性能](maintainability.md) を参照。

## 構成

```text
Metaroom
├── Client Runtime
│   ├── Rendering / Three.js
│   ├── Input / Camera / UI / Audio
│   ├── Avatar Presentation
│   └── Content Loader
├── World Runtime
│   ├── World / Room / Entity State
│   ├── WorldAction Validation / Simulation
│   └── Snapshot / Event
├── Transport
│   ├── Local Direct Calls
│   ├── P2P
│   └── Network Protocol
└── Content
    ├── World / Asset / Avatar Packages
    └── Plugin Packages / PluginGroups
```

## Client Runtime

- Three.js等による表示モデルの生成・更新・破棄
- 入力、カメラ、UI、音声
- UI Providerの登録・選択とPlatform / World / Contextual UIの表示基盤（詳細は [ui-architecture.md](ui-architecture.md)）
- アバターのモデル・アニメーション・表情の表示
- ユーザー操作をWorld Runtimeへの要求に変換
- Snapshot / Delta / Eventを受け取り表示へ反映
- アセット取得、デコード、キャッシュ、リソース解放

Clientは即時反応や予測を行ってよいが、共有状態の最終確定者であるとは限らない。

## World Runtime

Worldの論理的な正本とルールを扱う。

- World / Roomの構造とライフサイクル
- Object / Entityの識別・状態・所属・親子関係
- ObjectGroupの論理階層とTransform
- 共有操作の検証・適用
- 必要なシミュレーション
- Snapshot、Event、永続化対象の状態

内部のドメインモデルは通常のクラスを使ってよい。World RuntimeはThree.js Scene / Object3D、DOM、ブラウザーAPIに依存しない。保存・通信データもJavaScriptクラスのインスタンスに依存させず、異なる言語で扱えるSchemaを使う。

## Local と Remote

### LocalWorldServer

ブラウザーや将来のデスクトップアプリ内で動くWorld Runtime。

- 外部バックエンドなしでWorldを実行できる。
- 同一プロセス内は直接関数呼び出しを使い、ローカルのためだけにHTTP / WebSocketを挟まない。
- Remoteと同じ意味のWorldAction / Event / Snapshot契約を扱う。

### RemoteWorldServer

Clientとは別プロセスで動くWorld Runtime。

- 公開Protocol / Schemaに従えば第三者が独自実装できる。
- 公式実装はGo等を候補にできるが、Protocolを特定言語に限定しない。
- 認証、権限、永続化、再接続、互換性は別途定義する。

## 状態変更の流れ

共有状態を変更する操作では、必要に応じて次の流れを使う。

### 用語の区別

- **WorldAction**：Worldの論理状態に対する操作要求。Runtime / Authorityが検証し、適用する。
- **ChatCommand**：チャット入力欄などで利用者が入力する `/help`、`/tp` 等のコマンド。入力解析・権限確認・Handler呼び出しを担い、Worldを変更する場合はWorldActionへ接続する。
- **既存の `command` Registry**：v1のキーボード、ゲームパッド、メニュー等から名前付き操作を呼び出す仕組み。チャット専用ではなく、WorldActionとも別概念。v2の用語変更だけを理由に既存RegistryやPlugin APIを一括改名しない。


1. Client等がWorldAction（変更要求）を送る。
2. Runtime / Authorityが送信元、対象、権限、前提条件、状態Version等を検証する。
3. 成功した変更をStateへ適用する。
4. 確定した出来事をEventとして通知し、必要なSnapshot / Deltaを配信する。
5. Client Presentationが論理状態を表示へ反映する。

WorldActionは要求、Eventは確定後の出来事、Stateは現在の論理状態、Snapshotはある時点の状態、Deltaはその差分を表す。全てのUI操作をWorldAction化することや、全状態をイベントソーシングにすることは前提にしない。

### 実装（`context.entities`）

論理Stateと操作は `src/world/entity/` が所有する。初期実装の `WorldRuntime` は2026-12-24に廃止し、共有の仕組みを1つに統一した。書き方は[プラグインAPI](../plugin-api.md#共有する物)、同期の契約は[状態同期](replication-and-presentation.md#11-原則-マルチを意識せずに作れる)を参照。

- `EntityWorld` は規則を実行し、全Stateを保存・復元する。Three.js・DOM・Plugin Host・Transportに依存しない。規則が失敗した場合は、物の増減を含めて実行前へ戻す。
- `EntityHost` / `EntityClient` は確定と先行実行を担当する。操作の要求は送信元をTransportで確認し、Hostが対象・値・距離を検証する。
- `createEntityService` は表示・案内・通知を接続する。
- 途中で増減する物、複製、物のまとまりを扱う。
- 操作の対象にVersionは付けない。競合は、Hostが確定した順に規則を実行して解決する。

### 保存

- `entities.save()` は全部の物のStateを返す。`entities.load()` は内容を検証し、全件が有効な場合だけ置換する。
- `world-snapshot.js` は `{ schemaVersion: 3, worldId, definitionVersion, entities }` の変換・検証・上限を担当する。未知の版と破損を拒否する。定義版が異なる場合の自動移行は行わない。
- `platform/world-snapshot-store.js` はIndexedDBへの保存と取得を担当する。保存版を同一トランザクションで比較し、古い保存版による上書きを拒否する。
- 基準WorldのSave/Export/Importを、専用のChrome CIで検証する。壊れた保存は自動初期化・上書きしない。

## Transport と Authority

Transportはデータを運ぶ経路、Authorityは特定の状態・操作の最終結果を確定する主体であり、別の概念として扱う。

- P2Pを使っていても、参加者が一部状態のAuthorityを持つことがある。
- Remote Serverを使っていても、描画や予測はClientで行える。
- **Owner**：Objectやデータを所有・管理する主体。設定、利用、編集を行う権利の管理に関係する。
- **Authority**：特定のStateやWorldActionの結果を最終確定する実行主体。

例えば、ユーザーAが椅子のOwnerでも、共有World内で椅子を移動できるか・その位置を確定するかはRoom Sub-HostがAuthorityとして検証できる。Ownerは操作要求を出せる主体、Authorityは要求を検証して確定Stateを書き込む主体として分ける。OwnerであることだけでAuthority権限を得るわけではない。
- Coordinatorは発見・接続交渉等、Relayは通信中継を担う。どちらも必ずしもWorld状態を確定しない。

Authorityの単位はSession / Room / Region / Object / Feature / Persistence等が候補だが、細分化を最初から前提にしない。各状態について要求者・検証者・確定者・配信先を明確にする。相互作用する物理オブジェクトは、別々のAuthorityに分けると結果が一致しない可能性があるため、同じシミュレーション担当範囲にまとめる方法等を検証する。

## 軽量・分散運用

- 静的な建物・壁・床・装飾はWorldデータから各Clientがロードし、通常は毎Tick同期・シミュレーションしない。
- 停止中の動的Objectは可能な範囲でSleep / 非アクティブ化する。
- 入力・表示・ローカル予測はClientで処理し、共有状態の確定が必要な操作だけAuthorityへ要求する。
- 物理演算の対象と範囲を限定する。
- 永続化、不正対策、多数参加者等が必要な場合にRemote Serverや外部サービスを選択できる。
- 論理的な責務を先に定義し、運用上の必要性が出るまでマイクロサービス化しない。

## 非アクティブな対象の時間ベース評価

描画範囲外のObjectや非アクティブなRoomについて、毎Frame・毎Tickの更新を続ける必要があるかを対象ごとに判断する。描画対象、Simulation対象、同期対象、ロード対象は別々に管理する。

状態が経過時間から求められる対象は、毎Tick更新せず、最後に確定した時刻とパラメータを保持して、必要になった時点で経過時間から現在値を計算する方式を検討する。時間で発生時刻が決まる処理は、次の実行時刻を登録するEvent-driven方式も候補とする。

### 更新方式の分類案

| 種類 | 例 | 非アクティブ時の扱い |
| --- | --- | --- |
| 常時Simulationが必要 | 参加者と接触中の物理、進行中の相互作用 | 必要な頻度でSimulationを継続 |
| Sleep可能 | 静止した剛体、変化のない装置 | 条件を満たしたら更新を停止し、再活性化時に復帰 |
| 時間から評価可能 | クールダウン、成長、期限、既知の軌道上を動く装飾 | 最終更新時刻と条件を保存し、アクセス時に経過時間から評価 |
| Event-driven | 予約済みの開閉、スポーン、状態遷移 | 次回実行時刻を登録し、発生時に処理 |
| 表示専用の生成 | 遠景の微細な揺れ、装飾アニメーション | Clientで表示時にSeed・開始時刻等から生成 |

時間ベース評価を使う場合は、次を定義する。

- 時刻の基準（Session Clock、World Clock、UTC等）と時間単位。
- World停止中・全員退出中にも時間を進めるか。
- 最終確定時刻、現在状態、生成条件、Versionの保存方法。
- 再参加・再ロード時の経過時間評価と、時間が飛んだ場合の上限。
- 同じ状態を複数Clientが表示する場合の再現性とAuthority。
- 経過中に他Objectや参加者と相互作用した場合の処理。

衝突、接触、プレイヤー入力、経過中のイベントに依存する処理は、最終値だけを時間から求める方式では結果を再現できない場合がある。対象ごとに、常時Simulation、Sleep、時間ベース評価、Event-drivenを選ぶ。描画範囲外であることだけを理由にSimulationを停止しない。

## 階層型P2PとRoom Sub-Host（検討案）

World / Session全体を一人のHostが管理する代わりに、Roomごとに参加者の一人をSub-Hostとして割り当て、そのRoom内の状態管理・同期を担当させる階層型構成を候補とする。

### 役割の案

- **Root Host / Coordinator**：Sub-Host一覧、Roomと参加者の対応、Room間移動、Session全体の最低限の調整を扱う。
- **Room Sub-Host**：担当Room内の参加者、Entity、共有State、WorldAction検証、局所Simulationを担当する。
- **Participant Client**：表示、入力、ローカル予測を行い、担当Sub-HostへWorldActionを送る。
- **Remote Service（任意）**：Sub-Host不在時の引受け、永続化、信頼性が必要な処理などを提供する。

Root Hostは個々のEntityの高頻度更新を全て受け取る代わりに、Room単位のSub-Hostと参加者・接続・Room間イベントを管理する。各Sub-Hostは担当範囲の状態を保持し、Root Hostや他Sub-Hostとは必要な要約・移動・連携情報を交換する。

### 想定する利点

- 参加者とEntityの処理を複数Peerへ分散できる。
- Root Hostが扱う更新対象をRoom単位にまとめられる。
- Room内の高頻度同期を担当Sub-Hostと参加者の間で完結させやすい。
- Roomごとの負荷に応じて担当Peerを選び直す余地がある。
- 一つのHostがSession全体の詳細状態を処理する構成より、参加者数を増やせる可能性がある。

### 検証が必要な課題

- Sub-Hostの選出基準（端末性能、帯域、稼働時間、Room内の参加者数）。
- Sub-Hostが離脱・クラッシュした場合のSnapshot、Authority世代、再割当て。
- Sub-Host不在のRoomや参加者が一人しかいないRoomの扱い。
- Room境界を越える移動、Portal、チャット、物理相互作用、共有Eventの連携。
- 同一Objectが複数Roomに影響する場合のAuthorityと更新順序。
- Root Hostが全Sub-Hostを管理することによる新たなボトルネック。
- Sub-Host間通信の追加負荷、重複配信、遅延、ネットワーク分断。
- Clientが担当するSub-Hostの改ざん・不正な状態確定への対策。
- Roomの分割・統合、参加者数の偏り、負荷移譲。
- Root Host自体の移譲とSession全体の復旧。

Sub-Hostに分割しても、Session全体の計算量や通信量が自動的に減るわけではない。Root Hostの負荷、Sub-Host間通信、Roomの偏りを含め、単一Host方式と同じシナリオで比較する。担当範囲は描画範囲と同じ単位に固定せず、参加者・状態・相互作用の分割に適した単位を検討する。

現行の `@metaroom/p2p` はStar Sessionを基本にしている。複数Roomに対応するには、RoomごとにStar Sessionを構成するのか、複数SessionをRoot Hostが束ねるのか、別のPeer接続形態が必要かを調べる。既存APIだけで階層構成を実現できるとは仮定しない。

この方式は採用決定ではない。最初は単一Host方式を比較基準として維持し、複数Room・複数Sub-Hostの小規模実験で効果と複雑さを測る。

## 信頼と障害

Client Authorityは軽量・低遅延だが、改変されたClientの結果を無条件に信用できない。位置・演出等の影響が限定的な状態と、所有権・経済・勝敗等の信頼性が必要な状態を区別し、後者には信頼できるAuthorityや検証を用意する。署名は送信元確認に役立つが、計算結果の正しさまでは保証しない。

分散Authorityでは、担当者の切断・クラッシュ、最後の確定Snapshot / Version、権限移譲、古い更新の拒否、移譲中のWorldActionを扱う必要がある。全ての機能に高度な移譲機構を初期実装するのではなく、対象ユースケースから検証する。

## 現行実装からの移行

現行のObjectType / ObjectTrait、Character、Plugin Host、Shared States、Spatial Query、Simulation Clock、P2Pを捨てる前提にしない。状態所有者と更新経路を調べ、小さな機能を選び、Adapterとテストを通じてClient表示とWorld Runtimeを接続する。

現行の `defineRoom()` のRoomは、独立したシミュレーション・保存の境界としてのRoomと同一とは限らない。名称だけを置き換えず、対応関係と移行条件を確認する。

## 未決定事項

- WorldActionの冪等性、順序逆転、競合時の扱い
- Eventの順序・保持期間、Snapshot / Deltaの範囲と圧縮
- Authorityの粒度、移譲、切断時の復旧
- P2Pトポロジー、Coordinator / Relayの必要性
- Client予測と確定状態の補正
- クライアントAuthorityを許容する状態と信頼できるAuthorityを必要とする状態
- Remote Runtimeの認証・認可・永続化
- Plugin / Scriptの実行場所、権限、障害隔離
