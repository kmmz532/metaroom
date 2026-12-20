# Plugin / Runtime Extension モデル

## 1. 目的

MetaRoom Core は、起動・Plugin管理・ライフサイクル・最低限の権限境界・拡張機構の土台を提供する。一方、個別機能のAPIをすべてCoreが独占する必要はない。

Plugin自身が他Plugin向けのAPIを公開し、別Pluginがそれを依存先として利用できる構造を目指す。これはMinecraftにおける前提Modや共通API Modの考え方に近い。Core標準APIとPlugin提供APIを共存させる。端末固有の操作UIや特殊なワークフローまで公式機能として抱え込まず、第三者がPluginを通じて機能を追加できることを目指す。

拡張方式は、通常のAPIから内部処理への介入まで段階を設ける。ただし、全てを初期実装する方針ではない。

## 2. Coreに残す最小基盤

Coreが提供する責務の候補：
- アプリケーションとRuntimeの起動・終了
- Pluginの発見、Manifest読込、依存関係解決、ロード順序管理
- Plugin lifecycle（initialize / enable / disable / dispose等）
- Pluginの有効化・無効化と失敗診断
- API登録・公開・参照のための仕組み
- Pluginが宣言した権限の確認・実行時チェックの土台
- Core APIとPlugin APIの互換性情報
- Plugin間の循環依存検出
- Hook、Event、Registry等の既存拡張機構との接続

これはCoreが全てのAPIを実装するという意味ではない。CoreはAPIを提供・発見・接続する仕組みを持ち、実際の機能APIはCoreまたはPluginのどちらからでも提供できる。

## 3. PluginがAPIを提供するモデル

### 3.1 Provider Plugin / Consumer Plugin

- **Provider Plugin**：他Pluginが利用できるAPIやサービスを公開するPlugin。
- **Consumer Plugin**：Provider Pluginが公開するAPIに依存して機能するPlugin。
- **Core API**：全RuntimeやPluginで共通に必要な最低限の契約をCoreが提供するAPI。

例：Avatar Library Pluginが検索・ライブラリAPIを提供し、Avatar UI Pluginがそれを使って選択画面を提供する。Inventory PluginのAPIをShop PluginやTrading Pluginが利用する。Voice PluginのAPIをProximity Voice UI Pluginが利用する。

Providerを無効化・削除した場合、必須依存のConsumerは有効化できないか、明示的に機能停止する。任意依存の場合は代替動作・機能縮退・非表示などをConsumerが定義できるようにする。

### 3.2 JavaScriptでの存在確認

JavaScriptでは関数やプロパティの存在を調べられる。関数かどうかは `typeof api.someMethod === "function"` のように確認できる。プロパティの存在には `in` または `Reflect.has()`、自分自身が持つプロパティかの確認には `Object.hasOwn()` を使える。

ただし、存在確認はAPI連携の契約そのものではない。API Version、引数・戻り値、非同期性、エラー、権限、実行Runtime、ライフサイクルを定義する必要がある。単にグローバル変数が存在するかを調べる方式を標準のPlugin連携にしない。

### 3.3 Plugin間のAPI参照方式

実装候補を比較する：
1. **Plugin API Registry / Service Registry**：Providerが名前空間付きAPIを登録し、Consumerが取得する。Providerの有効状態、Version、権限を確認しやすく、動的な有効化・無効化にも対応しやすい。
2. **Manifestで依存宣言し、Plugin Namespaceから参照**：依存先が明示され、ロード順序を決めやすい。ConsumerからはProviderの公開APIを直接呼び出す自然な利用感にできる。
3. **ES Module / Package import**：ビルド時・配布時の依存解決に適する。実行時の追加・削除や複数Runtime間の共有には別の仕組みが必要。

これらは排他的とは限らない。Manifestで依存を宣言し、RuntimeではRegistryまたはNamespaceを通じて公開APIを利用する構成も考えられる。最終方式は未決定。

### 3.4 依存関係の種類

- **Required**：存在しなければPluginを有効化できない。
- **Optional**：存在すれば連携するが、なくても基本機能は動作する。
- **Version Range**：必要なAPI Version範囲を宣言する。
- **Runtime Scope**：Client、LocalWorldServer、RemoteWorldServer、Authorityなど、APIが提供される実行場所を宣言する。

循環依存は原則として許可せず、ロード前に検出する。依存先の停止時にConsumerへ通知し、保持済み参照を無効化する方法も必要。

## 4. 拡張の段階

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

## 5. 安定性と競合

Mixin-like方式は内部実装への依存が強く、Core更新で壊れやすい。以下を設計要件候補とする。

- ファイル名や関数名だけでなく、安定した Patch Point ID を対象にする。
- 対象Coreバージョン、Patch Pointバージョン、前提条件を宣言する。
- 適用できないパッチは黙って無視せず、理由を診断可能にする。
- 同じ対象を変更する複数Pluginの優先順位・競合・適用順を定義する。
- 適用前に競合を検出し、循環依存や順序の不定を防ぐ。
- Plugin停止時に登録・購読・変更を安全に解除できるようにする。
- 安定した公開APIで実現できる処理は、内部パッチに依存させない。

Patch Pointの公開は、Core内部の全メソッドを永続的なAPIにすることを意味しない。互換性レベルを分ける。

## 6. 権限と実行場所

Plugin Manifest は、実行対象（Client / Local Runtime / Remote Runtime / Authority）、必要権限、依存関係、対応バージョンを宣言する方向で検討する。

- Client Plugin が表示や入力を変更できても、共有状態の確定権限を自動的に得るわけではない。
- APIを提供するPluginの権限が、APIを利用するConsumerへ暗黙に引き継がれないようにする。
- Provider APIは、呼び出し元Pluginの権限・実行場所・利用可能な操作を検証できる必要がある。
- Authority側で実行する拡張は、該当Authorityの運営者が許可する必要がある。
- クライアントから届くCommandは、Runtime側で権限と妥当性を検証する。
- 任意コードを実行する場合のSandbox、ネットワーク・保存アクセス制限、署名、ユーザー同意は別途定義する。

## 7. 設計方針

- Public Plugin APIを第一選択とする。
- 安定した拡張ポイントが不足する場合は、Runtime Extensionを追加できるか検討する。
- Mixin-like Patchingは最後の手段として扱い、互換性リスクを明示する。
- すべての拡張段階を別々の巨大なInterface群にしない。実際に必要な契約だけを定義する。
- 拡張のためにCoreの内部構造を過度に固定しない。

## 8. 未決定事項

- Plugin APIの形式とバージョニング
- Patch Pointの宣言・適用方法
- パッチ順序、競合解決、依存関係
- 実行時パッチとビルド時変換の比較
- Sandboxingと権限モデル
- Remote Runtimeにおける拡張コードの配布・検証
- Pluginの停止・障害隔離・性能上限


## 9. アバター管理のPlugin化

アバターの検索、一覧、コレクション、インポート、アップロード、選択UI、ユーザー向け管理画面はPluginとして提供する方向を基本とする。

一方で、アバターをワールド内に表示・同期するための共通契約まで管理Pluginに閉じ込めると、アバター管理Pluginを外したときに既存AvatarEntityを扱えなくなる可能性がある。次を分けて検討する：

- **Core / Runtime側の共通契約候補**：AvatarEntityの識別、基本メタデータ、Rig・表現形式の識別、表示Runtimeへ渡す最小契約。
- **Avatar Management Plugin**：アバターの検索、保存、コレクション、インポート、選択、管理UI。
- **Avatar Provider Plugin**：外部アバター配布元や個人ライブラリとの接続。
- **Avatar Renderer / Rig Plugin**：特殊Rig、独自形式、追加表現の対応。

これらを最初から別々のPluginに分割する必要はない。責務の違いを記録し、実際に交換・追加したい単位が明確になってから分割する。管理Pluginを削除しても、既存AvatarEntityや保存済みデータを不用意に消さない。


## 10. Plugin Group / Plugin Pack

個々のPluginに加えて、複数Pluginをひとまとまりとして扱う **Plugin Group / Plugin Pack** の概念を設ける方向で検討する。

Plugin Packは複数Pluginをまとめて発見・配布・導入・更新・削除するための配布・管理単位であり、PluginそのものやRuntime上の実行単位とは区別する。

### 10.1 目的

- 関連するPluginをまとめて利用者に提供する。
- 公式・コミュニティ・個人がPluginの組み合わせを配布できる。
- 依存Plugin、推奨Plugin、任意Pluginをまとめて案内する。
- Pack単位で導入・更新・削除を支援する。
- Coreに含めない公式提供機能を、任意の追加パッケージとして配布できる。

### 10.2 公式Plugin Pack

MetaRoom公式が提供する、Core標準には含めない任意のPlugin群を公式Plugin Packとして配布する案がある。Packの製品名・ブランド名は未定であり、「ExtraPack」は正式名称として扱わない。

例えばアバター管理機能を公式Plugin Packに含めることは考えられる。ただし、これは例であり、アバター管理を必ず公式Plugin Packにするという決定ではない。Core依存性・利用者層・容量・更新頻度・必要性を比較して、個別Pluginとして配布するか、Packにまとめるかを決める。

公式Plugin PackはCoreと別に導入・更新・削除できることを基本とする。MetaRoom公式が提供することと、Core標準であることを同義にしない。

### 10.3 Pack Manifestの候補

Pack Manifestに含める情報の候補：
- Pack ID、表示名、説明、発行者、Version
- 対応Core Version / API Version
- 含まれるPluginのIDとVersion条件
- 必須・任意・推奨の区別
- Plugin間依存関係と導入順序
- 対応Runtime（Client / LocalWorldServer / RemoteWorldServer / Authority）
- 必要権限と外部接続先の概要
- ライセンス、署名、ハッシュ、配布元
- Pack更新時の互換性・移行情報

PackにPlugin本体を必ず同梱する必要はない。Plugin IDとVersionを列挙し、各Plugin Packageを別々に取得する方式も候補とする。これにより複数Packで同じPluginを共有し、重複ダウンロードを避けられる。

### 10.4 Plugin PackとPlugin依存関係の違い

- **Plugin dependency**：あるPluginが動作するために必要な別Pluginとの関係。
- **Plugin Pack**：利用者が複数Pluginをまとめて導入・管理するための配布単位。
- **Plugin Group**：UI上の分類やコレクションを指す場合もあるため、Packと同義にするかは未決定。

Packに含まれていることだけでPlugin間のAPI依存が成立するわけではない。依存関係は各PluginのManifestに明示する。Packから一つのPluginだけを外した場合に依存が壊れるかを検証し、必要な警告を出す。

### 10.5 Packの削除・更新

Packを削除するとき、Pack経由で導入されたPluginでも、別Packや個別導入から参照されているものを勝手に削除しない。導入元・依存元を追跡し、共有Pluginの参照数や利用状況を確認してから削除する。

Pluginが無効化・削除されても、Pluginが作成したユーザーデータやWorldデータを自動削除しない。データの所有者、Export方法、再導入時の復元方法を定義する。

### 10.6 未決定事項

- Plugin GroupとPlugin Packを同一概念にするか、UI分類と配布単位に分けるか。
- 公式Plugin Packの配布場所、署名、更新チャネル。
- Pack内PluginのVersion固定か範囲指定か。
- Packの一部だけ導入・更新・削除する操作。
- 複数Packが同じPluginの異なるVersionを要求した場合の解決。
- Packのロールバック、更新失敗時の復旧。
- 公式Packと第三者Packの信頼表示。
