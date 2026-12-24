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
    └── Plugin Packages / Plugin Packs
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

### V2-05のLocal proof（初期実装）

`src/world/world-runtime.js` の `WorldRuntime` が、World ID、Object ID / Type ID、個体ごとのVersionと不変のStateを所有する。Three.js・DOM・Plugin Host・Transportには依存しない。各型のルールは登録時にState validatorとWorldAction handlerを渡す。基準Worldの扉については `experiments/v2-baseline/device-state.js` が型固有のルールを定義し、Coreに扉固有の条件を追加しない。

- `registerObject({ id, typeId, initialState, validate, actions })`：初期Stateを検証して固定個体を登録。`registerObjectType` / `createObject` / `removeObject` で再利用型から動的個体を生成・破棄する。
- `read(id)`：凍結された `{ id, typeId, version, state }` を返す。直接変更はできない。
- `applyAction({ worldId, objectId, actionType, expectedVersion, payload })`：`actionType` はWorldActionの種類を表し、対象、Version、payload、変更後Stateを検証する。成功時にStateとVersionを確定してEventを通知する。拒否は言語非依存のcodeを返し、State/Versionを変更しない。同じStateを返す明示的なno-opはVersionを進めない。
- `subscribe(listener)`：確定後のEvent（下記のJSON契約）を購読する。解除関数を返す。通知の失敗では確定済みStateを戻さず、失敗数を実行結果に含める。WorldAction中の再入実行は拒否する。

#### WorldAction / EventのJSON契約

Local proofの公開契約を以下に固定する。DTOはJSONデータであり、型ごとのルールや描画資源を含めない。

```js
// WorldAction: request
{ worldId, objectId, actionType, expectedVersion, payload }
// WorldEvent: committed change
{ worldId, eventType: 'object-state-changed', actionType, object: { id, typeId, version, state } }
```

- `actionType` は要求と確定Eventで同じ意味を持つ。Eventの種類は `eventType`、Objectの型は `typeId` と区別する。旧proofの `type` は受理しない。
- WorldActionの5フィールドは必須で、追加フィールドも拒否する。payloadのない操作は `null` とする。IDと版はRuntimeで検証する。
- 拒否は `{ ok: false, code }`、no-opは `{ ok: true, changed: false, object }`、確定変更は `{ ok: true, changed: true, object, event, notificationErrors }`。no-op・拒否ではEventを発行しない。通知失敗数はローカル実行結果であり、確定Eventの一部ではない。
- V2-08ではこの論理契約を維持し、Protocol上の要求ID、接続から確認した送信元、Authority世代、配信順序等を別の通信エンベロープとして検証する。要求DTOへの自己申告の追加で権限を与えない。EventはWorldActionとして再実行しない。通信形式・Version・再送の規則はV2-08で実証する。

基準扉はPluginの個別値やMeshのvisibleを正本とせず、World Runtimeの値から表示・Colliderを再構築する。既存SharedStatesのboolean入口もWorldActionに接続した。ただしこれはローカルの入口であり、送信元・権限・共有順序・重複防止を実装するV2-08の代わりではない。動的Objectの生成・破棄・Snapshot復元、ObjectGroupの階層・Transform・Reparent・Ungroup・Cloneは実装済み。既存Plugin全体のState移行は未実装。現時点のデータ上限はローカル試作の値であり、通信相手の認証・権限検証の代わりではない。

### V2-06のSnapshot（初期実装）

- `WorldRuntime.createSnapshot()` は不変の論理データを返す。schema v2は `{ schemaVersion, worldId, definitionVersion, objects, groups, placements }`。ObjectのState/Version、ObjectGroupの親子階層・ローカルTransform、Object配置を保存する。schema v1はGroupなし・ルート配置として読み込む。
- `restoreSnapshot(snapshot)` は初期化段階（最初のWorldAction・Event購読より前）に限り成功できる。固定Objectの存在、動的Object Type、全State、Group参照・循環・Transformを検証し、全件成功時にのみ置換する。復元自体は実行中のEventを発行しない。購読側は復元済みStateから構築する。
- `world-snapshot.js` はJSONの変換・検証・上限を担当する。未知の版、破損、重複IDを拒否する。定義版が異なる場合の自動移行は行わない。
- `platform/world-snapshot-store.js` はIndexedDBへの保存と取得を担当する。保存版はObjectのVersionとは別で、同一トランザクションで比較し、古い保存版による上書きを拒否する。Runtimeは保存先を知らない。
- 基準WorldのSave/Export/Importで検証する。Importは別Runtimeで検証してから、明示的確認後に保存・再起動する。壊れた保存は自動初期化・上書きしない。Authority世代、保存Storeとschema v2の実ブラウザ統合検証は今後の課題。

## Transport と Authority

Transportはデータを運ぶ経路、Authorityは特定の状態・操作の最終結果を確定する主体であり、別の概念として扱う。

- P2Pを使っていても、参加者が一部状態のAuthorityを持つことがある。
- Remote Serverを使っていても、描画や予測はClientで行える。
- **Owner**：Objectやデータを所有・管理する主体。設定、利用、編集を行う権利の管理に関係する。
- **Authority**：特定のStateやWorldActionの結果を最終確定する実行主体。

例えば、ユーザーAが椅子のOwnerでも、共有World内で椅子を移動できるか・その位置を確定するかはArea Sub-HostがAuthorityとして検証できる。Ownerは操作要求を出せる主体、Authorityは要求を検証して確定Stateを書き込む主体として分ける。OwnerであることだけでAuthority権限を得るわけではない。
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

描画範囲外のObjectや非アクティブなAreaについて、毎Frame・毎Tickの更新を続ける必要があるかを対象ごとに判断する。描画対象、Simulation対象、同期対象、ロード対象は別々に管理する。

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

## 階層型P2PとArea Sub-Host（検討案）

World / Session全体を一人のHostが管理する代わりに、Room / Areaごとに参加者の一人をSub-Hostとして割り当て、そのArea内の状態管理・同期を担当させる階層型構成を候補とする。

### 役割の案

- **Root Host / Coordinator**：Sub-Host一覧、Areaと参加者の対応、Area間移動、Session全体の最低限の調整を扱う。
- **Area Sub-Host**：担当Area内の参加者、Entity、共有State、WorldAction検証、局所Simulationを担当する。
- **Participant Client**：表示、入力、ローカル予測を行い、担当Sub-HostへWorldActionを送る。
- **Remote Service（任意）**：Sub-Host不在時の引受け、永続化、信頼性が必要な処理などを提供する。

Root Hostは個々のEntityの高頻度更新を全て受け取る代わりに、Area単位のSub-Hostと参加者・接続・Area間イベントを管理する。各Sub-Hostは担当範囲の状態を保持し、Root Hostや他Sub-Hostとは必要な要約・移動・連携情報を交換する。

### 想定する利点

- 参加者とEntityの処理を複数Peerへ分散できる。
- Root Hostが扱う更新対象をArea単位にまとめられる。
- Area内の高頻度同期を担当Sub-Hostと参加者の間で完結させやすい。
- Areaごとの負荷に応じて担当Peerを選び直す余地がある。
- 一つのHostがSession全体の詳細状態を処理する構成より、参加者数を増やせる可能性がある。

### 検証が必要な課題

- Sub-Hostの選出基準（端末性能、帯域、稼働時間、Area内の参加者数）。
- Sub-Hostが離脱・クラッシュした場合のSnapshot、Authority世代、再割当て。
- Sub-Host不在のAreaや参加者が一人しかいないAreaの扱い。
- Area境界を越える移動、Portal、チャット、物理相互作用、共有Eventの連携。
- 同一Objectが複数Areaに影響する場合のAuthorityと更新順序。
- Root Hostが全Sub-Hostを管理することによる新たなボトルネック。
- Sub-Host間通信の追加負荷、重複配信、遅延、ネットワーク分断。
- Clientが担当するSub-Hostの改ざん・不正な状態確定への対策。
- Areaの分割・統合、参加者数の偏り、負荷移譲。
- Root Host自体の移譲とSession全体の復旧。

Sub-Hostに分割しても、Session全体の計算量や通信量が自動的に減るわけではない。Root Hostの負荷、Sub-Host間通信、Areaの偏りを含め、単一Host方式と同じシナリオで比較する。Areaは描画範囲と同じ単位に固定せず、参加者・状態・相互作用の分割に適した単位を検討する。

現行の `@metaroom/p2p` はStar Sessionを基本にしている。複数Areaに対応するには、AreaごとにStar Sessionを構成するのか、複数SessionをRoot Hostが束ねるのか、別のPeer接続形態が必要かを調べる。既存APIだけで階層構成を実現できるとは仮定しない。

この方式は採用決定ではない。最初は単一Host方式を比較基準として維持し、複数Area・複数Sub-Hostの小規模実験で効果と複雑さを測る。

## 信頼と障害

Client Authorityは軽量・低遅延だが、改変されたClientの結果を無条件に信用できない。位置・演出等の影響が限定的な状態と、所有権・経済・勝敗等の信頼性が必要な状態を区別し、後者には信頼できるAuthorityや検証を用意する。署名は送信元確認に役立つが、計算結果の正しさまでは保証しない。

分散Authorityでは、担当者の切断・クラッシュ、最後の確定Snapshot / Version、権限移譲、古い更新の拒否、移譲中のWorldActionを扱う必要がある。全ての機能に高度な移譲機構を初期実装するのではなく、対象ユースケースから検証する。

## 現行実装からの移行

現行のObjectType / ObjectTrait、Character、Plugin Host、Shared States、Spatial Query、Simulation Clock、P2Pを捨てる前提にしない。状態所有者と更新経路を調べ、小さな機能を選び、Adapterとテストを通じてClient表示とWorld Runtimeを接続する。

現行のroom / areaは将来のWorld / Room / Areaと名前が似ていても意味が同一とは限らない。名称だけを置き換えず、対応関係と移行条件を確認する。

## 未決定事項

- WorldActionの冪等性、順序逆転、競合時の扱い
- Eventの順序・保持期間、Snapshot / Deltaの範囲と圧縮
- Authorityの粒度、移譲、切断時の復旧
- P2Pトポロジー、Coordinator / Relayの必要性
- Client予測と確定状態の補正
- クライアントAuthorityを許容する状態と信頼できるAuthorityを必要とする状態
- Remote Runtimeの認証・認可・永続化
- Plugin / Scriptの実行場所、権限、障害隔離
