# v2 全体アーキテクチャ

## 1. 概要

v2 は、クライアント表示とワールドの論理実行を分け、ローカルとリモートで同じ意味のワールド操作を扱える構成を目指す。

```text
MetaRoom Client
├── Client Runtime
│   ├── Renderer / Three.js
│   ├── Input / Camera / UI
│   ├── Avatar Presentation
│   └── Content Loader
│
├── World Runtime 接続
│   ├── LocalWorldServer（ブラウザー内）
│   └── RemoteWorldServer（別プロセス）
│
├── Transport
│   ├── Direct Calls（Local）
│   ├── P2P
│   └── Network Protocol
│
└── Content
    ├── World Packages
    ├── Asset Packages
    ├── Avatar Library
    └── Plugin Packages
```

これは論理的な責務分割であり、最初から別プロセス・別パッケージに分けるという意味ではない。

## 2. Client Runtime

クライアント側の責務：

- Three.js による描画と表示用 Object の生成・破棄
- 入力、カメラ、UI、音声
- アバターのモデル・アニメーション・表情の表示
- ユーザー操作を World Runtime の要求へ変換
- Snapshot / Delta / Event を受け取り表示へ反映
- アセット取得、デコード、キャッシュ、リソース解放

Client Runtime は、ゲームルールの最終確定者である必要はない。ローカル実行時は LocalWorldServer と同一プロセスで動作する。

## 3. World Runtime

ワールドの論理的な正本を保持する。

- World / Room の論理構造
- Object / Entity の状態とライフサイクル
- ObjectGroup の親子関係と論理 Transform
- 操作要求の検証と適用
- 必要なシミュレーション
- Event、Snapshot / Delta
- 永続化に必要な状態

内部のドメインモデルは、World / Room / Entity / Avatar / Doorなどの概念に対応するクラスを基本候補とする。状態と振る舞いをまとめることで理解しやすくする一方、横断的な処理や大量データは専用のデータ構造・処理機構を使ってよい。

World Runtime は Three.js Scene、Object3D、Vector3、DOM に依存しない。JavaScriptのクラス設計を保存・通信プロトコルへ漏らさず、異なる言語のRuntimeでも扱えるデータ契約を使う。

## 4. Local と Remote

### LocalWorldServer

ブラウザーや将来のデスクトップアプリ内で動く World Runtime の実装名。

- 同一プロセス内は直接関数呼び出しを使う。
- ローカルのためだけに HTTP / WebSocket を挟まない。
- Remote と同じ意味の Command / Event / Snapshot 契約を使う。

### RemoteWorldServer

クライアントと別プロセスで動く World Runtime。

- 公開 protocol / schema に従う独立実装を許容する。
- 公式実装は Go を候補にできるが、protocol を Go 専用にしない。
- 認証、権限、永続化、再接続、互換性を別途定義する。

## 5. P2P の位置付け

P2P は廃止しない。通信経路と権威モデルは別の問題として扱う。

データごとに次を決める。

- 誰が状態を生成するか
- 誰が妥当性を検証するか
- 誰が最終状態を確定するか
- 誰に配信するか
- どの頻度・精度で同期するか

アバターの高頻度な姿勢データと、家具の位置・所有権・ロックでは必要な整合性が異なる。全てを同じ同期方式に押し込まない。

## 6. 現行実装からの境界

現在の ObjectType / ObjectTrait、Character、Plugin Host、Shared States、Spatial Query、Simulation Clock、P2P を捨てる前提にしない。各機能の状態所有者と更新経路を調べ、Client Adapter または World Runtime Adapter を介して段階的に接続する。

現在の room / area は将来の World / Room / Area と名前が似ていても、意味が一致するとは限らない。互換性や移行を確認せずに名称だけを置き換えない。

## 7. 軽量・分散型の運用方針

World Runtime は論理的な役割であり、常に中央の専用サーバーで稼働することを意味しない。ブラウザー内の LocalWorldServer を基本に、必要な機能だけをP2P参加者や任意のRemoteWorldServerへ分担できる構成を検討する。

静的ワールドの常時シミュレーションを避け、動的状態・共有状態・高信頼性が必要な状態だけを適切なAuthorityで処理する。CoordinatorやRelayなどの軽量サービスと、ゲーム状態を実際に確定するRemoteWorldServerは区別する。

Authorityはワールド全体に固定せず、Object / Room / Region / Featureなどの単位を候補として検討する。ただし、相互作用する物理オブジェクトのように一貫したシミュレーションが必要な範囲は同じAuthorityにまとめる必要があるかもしれない。

## 8. 拡張と表現同期

Client / Runtimeの拡張は、まず安定したPublic Plugin APIを使う。スマートフォン外部コントローラーやタブレット管理画面などの端末固有機能はPluginで実装し、Coreは入力・UI・Command連携に必要な拡張ポイントを提供する。Runtime ExtensionやMixin-like Patchingは高度な候補として別途互換性・権限を定義する。

アバター表現の同期では、共通定義があるエモート・アニメーションはID、Version、開始時刻、パラメータ等の意味的な状態を優先して送る。ボーン等の低水準状態は、共通定義がない場合などに限定してフォールバック候補とする。詳細は [extensions.md](extensions.md) と [replication-and-presentation.md](replication-and-presentation.md) を参照。
