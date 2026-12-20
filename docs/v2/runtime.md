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
