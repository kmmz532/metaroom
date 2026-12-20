# Plugin / Runtime Extension モデル

## 1. 目的

MetaRoom Core は必要最小限の標準機能と拡張ポイントを提供し、端末固有の操作UIや特殊なワークフローまで公式機能として抱え込まない。第三者が Plugin を通じて機能を追加できることを目指す。

拡張方式は、通常のAPIから内部処理への介入まで段階を設ける。ただし、全てを初期実装する方針ではない。

## 2. 拡張の段階

### 2.1 Public Plugin API

通常の拡張で最初に使う安定した公開API。

例：
- 入力ソースの登録と入力イベントの取得
- 独自UI、メニュー、操作パネルの追加
- 独自Object型、操作、Commandの登録
- 公開イベントの購読
- Pluginのロード・アンロードとリソース解放

スマートフォンを外部コントローラーにする機能や、タブレット用ワールド管理画面は Plugin の実装例であり、MetaRoom Core の標準機能として必須にしない。Core は入力・UI・Command連携などの必要最小限の拡張ポイントを提供する。

### 2.2 Runtime Extension

World Runtime の明示された拡張ポイントへ処理を追加する高度な方式。

候補：
- 移動・シミュレーション処理の前後
- Entity の生成・破棄
- Command の検証・適用前後
- 衝突・Spatial Query の追加ルール
- Snapshot / Event の変換や追加メタデータ

Runtime Extension は実行場所を宣言する。Clientだけで動く拡張と、LocalWorldServer / RemoteWorldServer / P2P Authority側でも実行される拡張を混同しない。

### 2.3 Mixin-like Patching

Minecraft Mixin のように、通常の公開APIでは変更できない既存処理へ限定的に介入する方式は、上級者向けの候補とする。

想定する介入：
- 対象処理の前後への処理挿入
- 条件付きの処理変更
- 特定処理の置き換え

これは採用済みAPIではなく、実現方式も未決定。Javaのバイトコード変換をそのまま移植する前提にはしない。JavaScript / TypeScript の実行環境、ビルド方式、最適化、Remote Runtimeとの互換性を調査して選ぶ。

## 3. 安定性と競合

Mixin-like方式は内部実装への依存が強く、Core更新で壊れやすい。以下を設計要件候補とする。

- ファイル名や関数名だけでなく、安定した Patch Point ID を対象にする。
- 対象Coreバージョン、Patch Pointバージョン、前提条件を宣言する。
- 適用できないパッチは黙って無視せず、理由を診断可能にする。
- 同じ対象を変更する複数Pluginの優先順位・競合・適用順を定義する。
- 適用前に競合を検出し、循環依存や順序の不定を防ぐ。
- Plugin停止時に登録・購読・変更を安全に解除できるようにする。
- 安定した公開APIで実現できる処理は、内部パッチに依存させない。

Patch Pointの公開は、Core内部の全メソッドを永続的なAPIにすることを意味しない。互換性レベルを分ける。

## 4. 権限と実行場所

Plugin Manifest は、実行対象（Client / Local Runtime / Remote Runtime / Authority）、必要権限、依存関係、対応バージョンを宣言する方向で検討する。

- Client Plugin が表示や入力を変更できても、共有状態の確定権限を自動的に得るわけではない。
- Authority側で実行する拡張は、該当Authorityの運営者が許可する必要がある。
- クライアントから届くCommandは、Runtime側で権限と妥当性を検証する。
- 任意コードを実行する場合のSandbox、ネットワーク・保存アクセス制限、署名、ユーザー同意は別途定義する。

## 5. 設計方針

- Public Plugin APIを第一選択とする。
- 安定した拡張ポイントが不足する場合は、Runtime Extensionを追加できるか検討する。
- Mixin-like Patchingは最後の手段として扱い、互換性リスクを明示する。
- すべての拡張段階を別々の巨大なInterface群にしない。実際に必要な契約だけを定義する。
- 拡張のためにCoreの内部構造を過度に固定しない。

## 6. 未決定事項

- Plugin APIの形式とバージョニング
- Patch Pointの宣言・適用方法
- パッチ順序、競合解決、依存関係
- 実行時パッチとビルド時変換の比較
- Sandboxingと権限モデル
- Remote Runtimeにおける拡張コードの配布・検証
- Pluginの停止・障害隔離・性能上限
