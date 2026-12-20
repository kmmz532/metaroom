# Reusable Libraries and Package Design

調査日：2026-12-20

## 1. 目的

MetaRoom本体から切り出したPackageを、別のアプリケーションでも利用・保守できる形にするため、既存Repositoryの構造とNode.js / npmのPackage設計資料を確認する。

このノートはMetaRoomの仕様ではなく、設計判断の根拠と検証項目をまとめる。

## 2. 既存Repositoryの確認

### @metaroom/p2p

- Repository: https://github.com/kmmz532/metaroom-p2p
- Version: 0.1.0
- License: MIT
- ES Module。exportsは現在ワイルドカード形式。
- PeerJSはdependenciesに含めず、PeerJS Transport Adapterがload関数から遅延ロードする。
- Session、StateSync、SharedLocks、Chunk Transfer、Screen Share等を個別モジュールとして提供。
- Node標準test runnerによるテストがある。
- MetaRoom本体はGitHubの特定Commitを依存先に指定している。

現状の抽象化は「どんな通信方式でもそのまま使える」ではない。SessionはPeerJSに似たPeer / Connectionの契約を前提にし、Screen ShareはMedia Callに近い契約を使う。Transport Adapterの境界を明文化し、異なる実装で適合性を確認する必要がある。

### @metaroom/avatar

- Repository: https://github.com/kmmz532/metaroom-avatar
- Version: 0.1.0
- License: MIT
- ES Module。exportsは現在ワイルドカード形式。
- threeと@pixiv/three-vrmをpeerDependenciesに指定し、fflateをdependenciesに指定。
- Archive、Rig、Bones、Material、Expression、Spring、Unity metadata、共有用GLB変換等のモジュールとテストがある。
- MetaRoom本体はGitHubの特定Commitを依存先に指定している。

現状はThree.js向けのAvatar処理ライブラリであり、Renderer非依存の一般Avatar標準ではない。VRM固有機能を利用しない利用者にもVRM依存が必須となる構造は避けられるか検討する。共有Singleton Contextや、MetaRoomのUI通知に相当する責務が残っていないか確認する。

## 3. Package設計の一次資料

### Node.js Package Entry Points

Node.js公式資料は、package.jsonのexportsを複数の公開Entry Pointや環境別条件を定義する仕組みとして説明している。exportsは公開APIの境界を明確にし、列挙していない内部パスへの依存を防ぐ。

- https://nodejs.org/api/packages.html

MetaRoomへの示唆：
- 現在のワイルドカードExportは便利だが、内部ファイルを意図せず公開APIにしてしまう可能性がある。
- 互換性を保ちながら、利用者が使うEntry Pointを段階的に明示する。
- Browser / Node / Workerで実装差が必要になった段階でConditional Exportsを検討する。最初から複雑な条件を増やさない。

### npm Peer Dependencies / Optional Peer Dependencies

npm公式資料では、peerDependenciesはホスト側Packageとの互換関係を示し、peerDependenciesMetaでOptionalにできると説明されている。npm 7以降はpeerDependenciesが通常インストールされる。

- https://docs.npmjs.com/cli/v11/configuring-npm/package-json/

MetaRoomへの示唆：
- Avatarのthree依存は利用側と同じThree.jsを共有するPeer Dependencyとして妥当な候補。
- VRM機能がOptionalなら、VRM依存もOptional Peer Dependencyや別Entry Point / 別Packageに分離できるか検証する。
- Optional化した場合は、未導入時のエラー・機能利用可否をAPIとして明示する。

### Semantic Versioning

SemVer 2.0.0は、公開APIを定義したうえで、互換性を壊す変更をMajor、後方互換の機能追加をMinor、後方互換の修正をPatchとする。

- https://semver.org/spec/v2.0.0.html

MetaRoomへの示唆：
- Version番号だけ先に付けるのではなく、公開API・データ形式・Protocol Versionを定義する。
- まだAPIが固まっていない0.xでは破壊的変更があり得ることを明示し、利用者と本体の依存Commitを固定して検証する。
- 公開後の同一Versionの内容を差し替えず、修正版は新Versionとして出す。

### 実例：Avatar Packageの責務分割

npm上の `@blcklab/anyo-avatar` は、Avatar Domain / Contracts / Renderer Integrationを中心Packageに置き、ViewerやVue Adapterを別Packageとして扱う構成を説明している。

- https://www.npmjs.com/package/@blcklab/anyo-avatar

MetaRoomへの示唆：
- Avatarの共通契約・Rig・表情等と、Viewer UI / Camera / Framework Adapterは別の責務。
- ただしMetaRoomの現在の `@metaroom/avatar` はThree.js前提なので、同じ分割をそのまま採用するのではなく、実際の依存関係を追って判断する。

### 実例：P2P PackageのRuntime境界

- [@p2play-js/p2p-game](https://www.npmjs.com/package/@p2play-js/p2p-game) はBrowserのWebRTC / DOMを前提とすることを明記し、Runtime範囲を利用者に伝えている。
- [p2p-netcat-core](https://www.npmjs.com/package/p2p-netcat-core) はBrowser Worker等で共有するCoreと、Go CLI側の共通Wire Formatを分ける例。

MetaRoomへの示唆：
- 「P2Pライブラリ」とだけ説明せず、Browser専用か、Nodeでも動くか、Worker対応か、Wire Formatを他言語で実装できるかを明記する。
- 将来Go製Serverと接続するなら、JavaScriptの関数やオブジェクトを通信契約にせず、言語非依存のMessage Schemaを独立して定義する。

## 4. 設計判断の候補

1. LibraryはMetaRoom Plugin APIに依存しない。
2. MetaRoom固有のUI、設定、通知、Storage、WorldモデルはAdapterで接続する。
3. 小さな独立機能は個別Entry Pointで利用でき、不要な機能の依存・ロードを避けられるようにする。
4. 公開APIと内部実装を分け、Entry Pointを契約としてテストする。
5. 依存Packageの共有が必要な場合はPeer Dependency、任意機能はOptional Peer Dependencyまたは別Packageを検討する。
6. Libraryの利用例を別の最小アプリケーションで実行し、MetaRoom外で動くことを継続的に検証する。

## 5. 追加調査・検証

- P2P：Data Channel / Media Channel、Transport Adapter、再接続、メッセージSchema、Authorityと認証を分離して比較する。
- Avatar：Three.js依存の範囲、VRM / PMX / FBX / GLB Provider、共有メタデータ、アーカイブ安全性を調査する。
- Package：npm公開、GitHub Releases、Exports、型定義、Browser / Node / Worker、Tree Shakingを比較する。
- 保守：SemVer、CHANGELOG、CI、依存更新、ライセンス・NOTICE、脆弱性対応を整える。
- 利用者視点：MetaRoomとは別の小さなデモアプリを作り、導入から破棄までを検証する。

## 6. 未決定事項

- npm公開をいつ開始するか。
- TypeScript型定義とJSDocの方針。
- CommonJS対応が必要か。
- P2PとAvatarのPackage分割をどこまで細かくするか。
- Libraryのサポート対象Runtimeと最低Version。
- MetaRoom本体と独立Packageのリリース・互換性管理。
