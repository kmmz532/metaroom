# Plugin / Runtime Extension

## 1. 基本方針

CoreはPluginのロード、Lifecycle、依存解決、権限境界、公開APIの基盤を提供する。個別機能のAPIはCoreだけでなく、Plugin自身も提供できる。

拡張は **Public Plugin API → Runtime Extension → Mixin-like Patching** の順に検討する。通常は安定した公開APIを使い、内部処理への介入は必要性が確認できた場合に限る。

CoreとPluginの責務分担は [core-boundaries.md](core-boundaries.md) を参照。UIの分類・標準UI置換契約は [ui-architecture.md](ui-architecture.md) を参照。

## 2. Plugin間API

### Provider / Consumer

- **Provider Plugin**：他Pluginが利用するAPIやサービスを公開する。
- **Consumer Plugin**：ProviderのAPIに依存して機能する。
- **Core API**：全Runtime・Pluginに必要な最低限の共通契約。

例：Avatar Library ProviderをAvatar UI Consumerが利用する。Inventory ProviderをShop Pluginが利用する。Voice ProviderをProximity Voice UIが利用する。

Providerを停止した場合、Required依存のConsumerは有効化を停止する。Optional依存は代替動作や機能縮退をConsumerが定義する。

### 依存宣言

Plugin Manifestで次を宣言する。

- Required / Optional依存
- API Version Range
- Runtime Scope（Client、LocalWorldServer、RemoteWorldServer、Authority等）
- 必要Capability・権限

循環依存はロード前に検出する。Provider停止時の通知と、Consumerが保持するAPI参照の失効も扱う。

### API参照方式

| 方式 | 特徴 |
| --- | --- |
| API Registry | Providerが名前空間付きAPIを登録し、ConsumerがRuntimeで取得 |
| Plugin Namespace | Manifestで依存先を宣言し、公開Namespaceから直接利用 |
| ES Module / Package | 開発時・配布時の依存解決、型定義、静的解析に適する |

Manifestで依存関係を宣言し、Registry / NamespaceからAPIを取得する構成や、型定義をPackageで共有する構成を比較する。最終方式は未決定。

JavaScriptの `typeof`、`in`、`Reflect.has()`、`Object.hasOwn()` は任意機能の存在確認に使える。正式なPlugin連携ではAPI Version、引数・戻り値、非同期性、エラー、権限、Runtime、Lifecycleを契約として定義する。

## 3. 拡張方式

### Public Plugin API

最初に利用する安定した拡張API。

- 入力ソース・入力イベントの登録
- 独自UI、メニュー、操作パネル
- Object型、操作、Commandの登録
- 公開Eventの購読
- Plugin Lifecycleとリソース解放

標準UIの追加・非表示・置換もPublic Plugin APIの対象とする。標準UIは置換可能なDefault UI Providerとして扱い、Pluginは宣言したUI ID / Slot / RegionをAdd / Hide / Replaceできる。Platform UI全体を独自Shellへ置き換えるFull Shell Replacementも設計対象とする。Providerの競合、権限、Unload、失敗時の復帰は [ui-architecture.md](ui-architecture.md) を正本とする。

スマートフォン外部コントローラーやタブレット用管理UIなどは、このAPIを使うPluginの実装例とする。

### Runtime Extension

World Runtimeの明示した処理境界へ処理を追加する方式。

- 移動・Simulationの前後
- Entityの生成・破棄
- Commandの検証・適用前後
- Collision / Spatial Queryの追加ルール
- Snapshot / Eventの変換や追加メタデータ

実行場所を宣言し、Client内の拡張とAuthority側の拡張を区別する。

### Mixin-like Patching

Minecraft Mixinのように、既存処理へ前後処理・条件付き変更・置き換えを行う高度な拡張方式。Web / JavaScript / Goでは実行環境やビルド方式が異なるため、具体的な実現方法は未決定。

Patchingを許可する場合は次を定義する。

- 安定したPatch Point IDと対象Version
- 前提条件と適用可否の診断
- 複数Patchの優先順位・適用順・競合解決
- Plugin停止時の解除
- 互換性レベルと失敗時の扱い

内部処理の全てを安定APIとして公開する必要はない。Patch対象は限定し、通常APIで実現できる機能はそちらを優先する。

## 4. 権限・実行環境

Manifestで実行場所、必要権限、依存関係、対応Versionを宣言する。

- Client Pluginが表示・入力を変更できても、共有状態の確定権限は得ない。
- Providerの権限をConsumerへ暗黙に引き継がない。
- Provider APIは呼び出し元の権限とRuntime Scopeを検証する。
- Authority側の拡張は、そのAuthorityを運営する主体が許可する。
- ClientからのCommandはRuntime側で権限・妥当性を検証する。
- 任意コードにはSandbox、Network / Storage Access制限、署名、ユーザー同意、Resource Limitを検討する。

## 5. Plugin Lifecycleと互換性

PluginのLifecycleは、発見、依存解決、ロード、初期化、有効化、無効化、破棄を扱う。停止時にはHook、Listener、UI、Task、API参照、リソースを解放する。

Plugin APIのVersionとPlugin本体のVersionは分けて管理する。Provider停止、依存Version不一致、ロード失敗、更新・Migration・Rollbackを診断できるようにする。安定性区分、Versionの意味、互換Adapter、対応範囲とデータ移行の方針は [compatibility.md](compatibility.md) を正本とする。

## 6. Plugin Pack

**Plugin Packは複数Pluginの発見・配布・導入・更新・削除をまとめる単位**とする。Pluginの実行単位やPlugin間API依存とは別の概念。

### Manifest

Pack Manifestに含める候補：

- Pack ID、名前、発行者、Version
- 対応Core / API Version
- Plugin IDとVersion条件
- Required / Optional / Recommendedの区別
- Runtime Scopeと必要権限
- ライセンス、署名、Hash、配布元
- 更新・互換性・Migration情報

Plugin本体をPackに同梱せず、IDとVersionを参照して個別取得する方式も可能とする。複数Packで同じPluginを共有できるようにする。

### Plugin dependencyとの違い

- **Plugin dependency**：Pluginが動作するために必要な別Pluginとの関係。
- **Plugin Pack**：利用者がPlugin群をまとめて管理するための配布単位。
- **Plugin Group**：UI上の分類・コレクションを指す可能性があり、Packと同一概念にするかは未決定。

例えば、Avatar PackにAvatar Library ProviderとAvatar Selection UIが含まれる場合、Selection UIがLibrary APIをRequired dependencyとして宣言する。Packは両方を一括導入するためのまとまりであり、API依存はSelection UIとProviderの間にある。別のPackが同じProviderを利用することもできる。

つまり、Plugin dependencyは「動作時に何を必要とするか」、Plugin Packは「利用者へ何をまとめて配布するか」を表す。Packに含まれていることだけではAPI依存は成立しない。各PluginのManifestに依存を宣言する。

Pack削除時は、他Packや個別導入から参照されているPluginを削除しない。Pluginの削除・停止によってWorld / User Dataも自動削除しない。

公式Plugin PackはCoreとは独立して提供できる任意の配布物とする。名称やブランドは未定で、「ExtraPack」は正式名称として扱わない。

## 7. 未決定事項

- Plugin APIの公開形式とVersion管理
- Registry / Namespace / ES Moduleの組み合わせ
- Provider停止時のConsumer停止・縮退動作
- Runtime Extensionの具体的な拡張ポイント
- Patch Point、適用順、競合解決、互換性
- Sandbox、Capability、Resource Limit
- PackとPlugin Groupの用語・責務
- Pack内Version解決、部分更新、Rollback
- Plugin更新時のMigrationと失敗時の復旧
- UI Provider API、UI ID / Slot / Region、Full Shell Replacementの契約
