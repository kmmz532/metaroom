# v2 World Runtime

## 1. 目的

ワールドの論理状態とルールを実行する境界を定義する。ローカル実行とリモート実行で、操作の意味とデータ契約を揃える。

## 2. LocalWorldServer

ブラウザーや将来のデスクトップアプリ内で動く World Runtime。

- 外部バックエンドなしでワールドを利用できる。
- 同一プロセス内では直接関数呼び出しを使う。
- ローカルのためだけに HTTP / WebSocket を挟まない。
- Remote と同じ意味の Command / Event / Snapshot 契約を扱う。

## 3. RemoteWorldServer

クライアントと別プロセスで動く World Runtime。

- 公開された protocol / schema に従えば、第三者が独自実装できる。
- 公式実装は Go を候補にできるが、protocol は言語非依存にする。
- 認証、アクセス制御、永続化、切断・再接続、互換性を定義する。

## 4. Command / Event / State

- **Command**：状態変更を求める要求。検証前の意図である。
- **Event**：検証・適用が確定した後に発行される出来事。
- **State**：Runtime が保持する現在の論理状態。
- **Snapshot**：接続・復元時点の状態全体または必要範囲。
- **Delta**：Snapshot 以降の差分。

全ての UI 操作を Command にしない。共有ワールド状態の変更や権限検証が必要な操作から対象にする。

例：Sit Command を受け、Runtime が Avatar、Seat、距離、権限、空席を検証し、成功時に着席状態を更新して Event を発行する。

## 5. 権威と P2P

通信方式と権威モデルを分ける。機能ごとに、状態の生成者、検証者、確定者、配信先を定義する。

- Avatar の高頻度な姿勢は低遅延と頻度が重要。
- 家具の位置・所有権・ロックは競合防止と確定状態が重要。
- 音声・一時的な演出は別の要件を持つ。

現在の P2P ホストは汎用 World Runtime ではない。既存の StateSync / SharedLocks / 検証処理を調査し、段階的に接続する。

## 6. 保存とデータ互換性

通信・保存データには安定 ID、型 ID、Schema Version を持たせる。JavaScript のクラスインスタンスや Three.js Object3D を wire format にしない。

保存・同期する論理状態と、描画専用・入力専用・一時的予測状態を区別する。全状態をイベントソーシングにすることは前提にしない。

## 7. Runtime が依存しないもの

World Runtime は Three.js Scene / Object3D / Vector3 / DOM に依存しない。クライアント側は Runtime の論理状態を表示モデルへ変換する Adapter / Renderer を持つ。

## 8. 未決定事項

- Command の粒度、冪等性、再送・競合時の扱い
- Event の順序・再生・保持期間
- Snapshot / Delta の範囲と圧縮
- サーバー権威と P2P の機能別分担
- Plugin / Script の実行場所と権限
- 永続化方式とバックアップ
- 認証・認可・所有権の標準
- 意味的なアニメーション状態と低水準パーツ状態の同期フォーマット

## 9. 軽量・分散型の実行とAuthority

RemoteWorldServer に全ワールドの全シミュレーションを集中させることは前提にしない。LocalWorldServer、P2P参加者、必要に応じたRemoteWorldServerや軽量サービスが、機能・オブジェクト・領域ごとに責務を分担できる方向を検討する。

- 静的ワールドデータは原則として各クライアントがロードし、常時同期・シミュレーションしない。
- クライアントで即時反応や予測を行い、共有状態の確定は対象のAuthorityが担う。
- Authority はワールド全体だけでなく、Object / Room / Region / Feature 単位に分けられる可能性がある。
- P2Pは通信方式であり、Authorityの配置とは別に決める。
- Coordinator / Relay は接続・中継のための軽量サービスであり、必ずしもゲーム状態をシミュレーションしない。
- Authorityを持つ参加者の離脱、権限移譲、古い更新の拒否、Snapshot復元を設計する。
- クライアントAuthorityを許容するデータと、信頼できるRemote Authorityを必要とするデータを区別する。

Object単位のAuthorityだけでは、複数物体が衝突する物理シミュレーションの一貫性を保証できない。相互作用する物体群を同じAuthorityに置くか、Region単位で管理するかなどを検証する。

## 10. 意味的な状態同期

共通の表現定義を送受信側が持つ場合は、低水準の姿勢データを連続送信するより、意味的な状態・イベントを送ることを優先する。

例えばアバターのエモートは、Emote ID、Version、開始時刻、必要なパラメータを送信し、各Clientがローカルのアニメーション定義から再生する。受信側に同じ定義がない場合は、共通表現への置き換え、アセット取得、または必要なボーン等のパーツ状態を送る方式をフォールバック候補とする。

この表現方式はP2P、ホスト型、RemoteWorldServerのいずれでも利用できる。誰が状態を確定するか（Authority）と、状態をどの形式で配信するかは別々に決める。表示のための予測・補間は、確定した論理状態と区別する。

任意のJavaScript関数やコードを通信して実行することを標準方式にしない。言語非依存のID、Version、時刻、パラメータ、宣言的な動作定義を優先する。

詳細は [replication-and-presentation.md](replication-and-presentation.md) を参照。
