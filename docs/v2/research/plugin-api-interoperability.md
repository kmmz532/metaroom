# Plugin API Interoperability Research

## 調査目的

PukiWikiのように標準機能の多くをPluginとして提供し、Minecraft ModのようにPlugin / Mod自身が他の拡張向けAPIを提供できる構成を調査する。Coreが全てのAPIを実装するのではなく、Coreは起動・依存解決・ライフサイクル・権限・API発見の共通基盤を提供し、個別領域のAPIはPluginも提供できる構造を検討する。

## Paper Plugin：依存PluginとAPI共有

資料：
- https://docs.papermc.io/paper/dev/how-do-plugins-work/
- https://docs.papermc.io/paper/dev/getting-started/paper-plugins/
- https://docs.papermc.io/paper/reference/paper-plugins/
- https://docs.papermc.io/paper/adding-plugins/

PaperのPluginはエントリーポイントとライフサイクルを持ち、Plugin間の依存関係を宣言できる。Paper Pluginの説明では、Plugin間で相互に通信・連携でき、依存関係のロード順序や循環依存も扱われる。依存PluginのAPIを利用する構成は、MetaRoomのProvider / Consumerモデルを考えるうえで参考になる。

**MetaRoomへの応用候補**
- Provider Pluginが公開APIを持ち、Consumer Pluginが依存関係をManifestで宣言する。
- 必須依存と任意依存を区別する。
- API VersionとPlugin Versionを分離して管理する。
- Providerが無効化された場合、Consumerの停止・機能縮退・代替実装への切り替えを定義する。
- 依存関係の循環をロード前に検出する。

**そのまま採用しない点**
- Java ClassLoaderやPaper固有のPlugin LoaderをMetaRoomに移植しない。
- Plugin間のクラスパス共有と、ブラウザー上のJavaScript PluginのAPI共有は同じ問題ではない。
- Pluginが同一プロセスで実行される場合、API呼び出しの存在だけでセキュリティ境界が成立するわけではない。

## PukiWiki：標準Plugin群による機能構成

資料：
- https://github.com/pukiwiki/pukiwiki

PukiWikiは70を超える標準添付Pluginを持ち、ブロック型、インライン型、アクション型など用途に応じた呼び出し形式を説明している。ページ閲覧や編集に関係する処理もPluginとして提供される例がある。

**MetaRoomへの応用候補**
- 標準機能の多くを公式Pluginとして配布し、ユーザーが必要に応じて有効化・無効化できるようにする。
- CoreはPluginを動かす土台に集中する。
- Pluginの提供APIを別Pluginが利用することで、機能を組み合わせる。

**注意点**
- 3D Runtimeにはワールド状態・同期・権限・描画など、Wikiとは異なる共通契約が必要。
- 起動・障害復旧・Plugin管理のための最低限のUIやコマンドはCoreに残す必要があるか検討する。

## JavaScriptでAPIの存在を調べる

資料：
- MDN typeof: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/typeof
- MDN Object.hasOwn(): https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/hasOwn
- MDN Reflect.has(): https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Reflect/has

JavaScriptには、関数やプロパティの存在・型を調べる標準機能がある。

- typeof value === "function"：値が関数かを確認する。
- "methodName" in api：自身またはプロトタイプチェーン上にプロパティがあるか調べる。
- Object.hasOwn(api, "methodName")：自身が直接持つプロパティか調べる。
- Reflect.has(api, "methodName")：in演算子と同様の確認を関数形式で行う。

ただし、これらはAPIの互換性・依存関係・権限・実行場所を保証しない。存在確認は任意機能の検出などに使えるが、正式なPlugin連携ではManifest、API Version、契約、権限検証を別途定義する必要がある。

## MetaRoomで比較するAPI連携方式

### 1. Plugin API Registry / Service Registry

Providerが名前空間付きAPIを登録し、ConsumerがRegistryから取得する方式。

利点：
- Providerの有効状態・Version・権限を確認しやすい。
- 動的なPlugin有効化・無効化に対応しやすい。
- APIの登録・解除をライフサイクルと結び付けられる。

課題：
- Registry自体が巨大な万能サービスにならないようにする。
- 取得済みAPI参照の失効やProvider停止通知が必要。
- 型定義・API契約の配布方法を決める必要がある。

### 2. Manifest依存 + Plugin Namespace

Consumerが依存ProviderをManifestで宣言し、ロード後にProviderの公開NamespaceからAPIを直接呼び出す方式。

利点：
- 依存関係とロード順序が明確。
- Consumer側のコードはProviderの関数を直接利用できる。
- 前提Modに近い開発体験を作れる。

課題：
- 依存先が無効化された場合の挙動を定義する。
- バージョン不一致・循環依存・Runtime違いを解決する。
- Namespaceの公開範囲を限定し、内部実装を誤って公開しない。

### 3. ES Module / Package import

ビルド時や配布時に依存パッケージを解決する方式。

利点：
- JavaScript / TypeScriptの型・開発ツールと相性がよい。
- 静的解析やバンドラーの最適化を利用できる。

課題：
- 実行中のPlugin追加・削除やHot Unloadとの相性を確認する必要がある。
- 同じAPIを複数Runtime（Client / LocalWorldServer / RemoteWorldServer）で使う場合、配布・実行環境の差を扱う必要がある。

これらは排他的とは限らない。Manifestで依存関係を宣言し、API契約・型定義はPackageとして配布し、RuntimeではRegistryまたはNamespaceから取得するハイブリッドも候補となる。

## 推奨する検討モデル（未確定）

- CoreはPlugin Loader、依存解決、ライフサイクル、権限確認、API登録・発見の最小機構を持つ。
- Core APIは全Pluginに必要な低レベル共通契約に絞る。
- 個別ドメインのAPIはProvider Pluginが公開できる。
- Consumer PluginはRequired / Optional依存と必要API Versionを宣言する。
- APIは名前空間・Version・Runtime Scopeを持つ。
- Provider停止時のConsumerへの通知と参照失効を定義する。
- PluginがAPIを公開することと、呼び出し元へ権限を委譲することを分ける。
- API存在確認は任意機能検出の補助とし、依存解決の代替にしない。

## 検証したいケース

1. Avatar Library ProviderとAvatar Selection UI Consumer。
2. Inventory ProviderとShop / Trading Consumer。
3. Voice ProviderとProximity Voice UI Consumer。
4. World Editing API Providerと別UI Consumer。
5. Provider Pluginの無効化・削除・Version更新。
6. Required / Optional依存が混在する場合。
7. 循環依存・依存Version不一致。
8. Clientにしか存在しないAPIをRemote Authority Pluginが要求した場合。
9. API呼び出し権限がないConsumerからのアクセス。
10. Provider停止後にConsumerが古いAPI参照を保持している場合。

関連：[../extensions.md](../extensions.md)、[../vision.md](../vision.md)。
