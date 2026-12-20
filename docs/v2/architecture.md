# v2 全体アーキテクチャ

## 目的

Clientの表示・入力と、Worldの論理状態・ルールを分離する。ブラウザー内で完結するLocal実行を基本にしつつ、必要なWorldはP2P参加者や独立したRemote Serverへ処理を委ねられる構成を目指す。

初期実装は同一プロセス内で責務を分け、運用上の必要が出た境界からPackageやProcessを分離する。

## 構成

```text
MetaRoom
├── Client Runtime
│   ├── Rendering / Three.js
│   ├── Input / Camera / UI / Audio
│   ├── Avatar Presentation
│   └── Content Loader
├── World Runtime
│   ├── World / Room / Entity State
│   ├── Command Validation / Simulation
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
- Remoteと同じ意味のCommand / Event / Snapshot契約を扱う。

### RemoteWorldServer

Clientとは別プロセスで動くWorld Runtime。

- 公開Protocol / Schemaに従えば第三者が独自実装できる。
- 公式実装はGo等を候補にできるが、Protocolを特定言語に限定しない。
- 認証、権限、永続化、再接続、互換性は別途定義する。

## 状態変更の流れ

共有状態を変更する操作では、必要に応じて次の流れを使う。

1. Client等がCommand（変更要求）を送る。
2. Runtime / Authorityが送信元、対象、権限、前提条件、状態Version等を検証する。
3. 成功した変更をStateへ適用する。
4. 確定した出来事をEventとして通知し、必要なSnapshot / Deltaを配信する。
5. Client Presentationが論理状態を表示へ反映する。

Commandは要求、Eventは確定後の出来事、Stateは現在の論理状態、Snapshotはある時点の状態、Deltaはその差分を表す。全てのUI操作をCommand化することや、全状態をイベントソーシングにすることは前提にしない。

## Transport と Authority

Transportはデータを運ぶ経路、Authorityは特定の状態・操作の最終結果を確定する主体であり、別の概念として扱う。

- P2Pを使っていても、参加者が一部状態のAuthorityを持つことがある。
- Remote Serverを使っていても、描画や予測はClientで行える。
- Owner（操作・管理主体）とAuthority（最終確定者）は必ずしも同じではない。
- Coordinatorは発見・接続交渉等、Relayは通信中継を担う。どちらも必ずしもWorld状態を確定しない。

Authorityの単位はSession / Room / Region / Object / Feature / Persistence等が候補だが、細分化を最初から前提にしない。各状態について要求者・検証者・確定者・配信先を明確にする。相互作用する物理オブジェクトは、別々のAuthorityに分けると結果が一致しない可能性があるため、同じシミュレーション担当範囲にまとめる方法等を検証する。

## 軽量・分散運用

- 静的な建物・壁・床・装飾はWorldデータから各Clientがロードし、通常は毎Tick同期・シミュレーションしない。
- 停止中の動的Objectは可能な範囲でSleep / 非アクティブ化する。
- 入力・表示・ローカル予測はClientで処理し、共有状態の確定が必要な操作だけAuthorityへ要求する。
- 物理演算の対象と範囲を限定する。
- 永続化、不正対策、多数参加者等が必要な場合にRemote Serverや外部サービスを選択できる。
- 論理的な責務を先に定義し、運用上の必要性が出るまでマイクロサービス化しない。

## 信頼と障害

Client Authorityは軽量・低遅延だが、改変されたClientの結果を無条件に信用できない。位置・演出等の影響が限定的な状態と、所有権・経済・勝敗等の信頼性が必要な状態を区別し、後者には信頼できるAuthorityや検証を用意する。署名は送信元確認に役立つが、計算結果の正しさまでは保証しない。

分散Authorityでは、担当者の切断・クラッシュ、最後の確定Snapshot / Version、権限移譲、古い更新の拒否、移譲中のCommandを扱う必要がある。全ての機能に高度な移譲機構を初期実装するのではなく、対象ユースケースから検証する。

## 現行実装からの移行

現行のObjectType / ObjectTrait、Character、Plugin Host、Shared States、Spatial Query、Simulation Clock、P2Pを捨てる前提にしない。状態所有者と更新経路を調べ、小さな機能を選び、Adapterとテストを通じてClient表示とWorld Runtimeを接続する。

現行のroom / areaは将来のWorld / Room / Areaと名前が似ていても意味が同一とは限らない。名称だけを置き換えず、対応関係と移行条件を確認する。

## 未決定事項

- Commandの冪等性、順序逆転、競合時の扱い
- Eventの順序・保持期間、Snapshot / Deltaの範囲と圧縮
- Authorityの粒度、移譲、切断時の復旧
- P2Pトポロジー、Coordinator / Relayの必要性
- Client予測と確定状態の補正
- クライアントAuthorityを許容する状態と信頼できるAuthorityを必要とする状態
- Remote Runtimeの認証・認可・永続化
- Plugin / Scriptの実行場所、権限、障害隔離
