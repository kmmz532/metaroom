# 独立ライブラリの設計方針

## 1. 目的

MetaRoomのために作ったコードを、MetaRoom本体に閉じず、他のWebアプリケーション・ゲーム・ツールでも利用できる独立ライブラリとして育てる。

MetaRoomは最初の利用者・実証環境の一つであり、ライブラリの唯一の利用先ではない。MetaRoom固有の画面、Plugin Host、Worldモデル、保存形式、ユーザー設定をライブラリの必須条件にしない。

## 2. パッケージとPluginの違い

- **Library**：アプリケーションから関数・クラス・データ契約を直接利用する再利用可能なコード。
- **Plugin**：特定のアプリケーションが定めるLifecycle、権限、拡張APIに接続して機能を追加するもの。
- **Plugin Pack**：複数Pluginの配布・導入・更新をまとめるもの。
- **Application**：画面、ユーザー体験、アプリ固有の状態・運用を組み立てるもの。

LibraryをMetaRoom Pluginとして利用することはできるが、Library自体にMetaRoomのPlugin APIを要求しない。Plugin Adapterはアプリケーション側または別パッケージに置く。

## 3. 基本方針

1. **独立して利用できる**：MetaRoomの内部パス、グローバル状態、起動順序、設定ファイルを必須にしない。
2. **依存を明示する**：必要な外部ライブラリ・Runtime・ブラウザー機能をpackage.jsonとREADMEに記載する。
3. **利用者が制御できる**：通信、ストレージ、ログ、時計、乱数、進捗通知など環境依存の機能は、可能な範囲で引数として注入する。
4. **小さく組み合わせられる**：P2P接続を使わずチャンク転送だけ使う、VRMを使わずThree.js上のAvatar utilityだけ使う、といった部分利用を妨げない。
5. **アプリ固有の都合を持ち込まない**：UI文言、Toast、設定保存、アカウント、World概念などは原則として利用側が提供する。
6. **公開契約をテストする**：READMEの例を実行テストにし、外部利用者の視点でImport・初期化・破棄・エラーを検証する。
7. **互換性を管理する**：SemVer、変更履歴、最低Runtime、依存Version、データ形式Versionを明示する。
8. **安全性を仕様に含める**：外部入力の検証、サイズ上限、タイムアウト、リソース解放、信頼境界を定義する。

## 4. 現在の独立パッケージ

### @metaroom/p2p

Repository: [metaroom-p2p](https://github.com/kmmz532/metaroom-p2p)

現状の公開モジュールには、Star Session、PeerJS Transport Adapter、参加者一覧、接続管理・Sequence Filter、招待コード、Chunk Transfer、StateSync、Screen Share、SharedLocksがある。

**良い点**
- PeerJSをpackageの必須依存にせず、Transportを外から渡す方向になっている。
- StateSyncやChunk Transferなど、MetaRoom以外でも利用できる機能が分割されている。
- Node標準のテストランナーを使ったテストがある。
- MIT License。

**独立ライブラリとして詰める点**
- 現在のTransport契約はPeerJSのPeer / Connectionに似た形を前提にしている。完全に任意のTransportというより、PeerJS互換Adapterを差し替えられる設計。契約を明文化し、別実装Adapterで検証する。
- Screen ShareはPeerJSのMedia Callに近いAPIを前提とするため、Data TransportとMedia Transportの責務を分ける。
- StateSync / SharedLocksはホスト権威モデルを含む。汎用同期基盤と、ホスト権威のポリシーをどこまで分けるか検討する。
- StateSyncの時計・待機処理、Chunk Transferの接続バッファ参照など、環境依存部分を注入可能にするか整理する。
- 認証・暗号化・信頼できるAuthorityを自動的に提供するライブラリだと誤解させない。Transport暗号化、参加者認証、状態の正当性検証は別の契約として説明する。
- Host切断、再接続、重複・順序逆転、巨大データ、悪意ある入力、途中キャンセルを外部利用者向けに検証する。

### @metaroom/avatar

Repository: [metaroom-avatar](https://github.com/kmmz532/metaroom-avatar)

現状はThree.js向けのAvatar処理を中心に、Archive抽出、ボーン・Rig、材質、表情、Spring、Unity設定読み取り、共有用GLB変換、Remote Avatar準備などを提供する。

**良い点**
- MetaRoom本体から独立したpackageとして分離されている。
- Three.jsとVRM Runtimeの依存をpeerDependenciesとして明示している。
- Archive処理やモデル変換など、他のAvatar対応アプリでも価値がある処理がある。
- 個別モジュールとテストが存在する。
- MIT License。ただしvendor由来コードのライセンス表示は維持する。

**独立ライブラリとして詰める点**
- Three.js依存のライブラリであり、現時点でRenderer非依存のAvatar標準仕様ではないことを明記する。
- VRM Runtimeを使わない利用者にも@pixiv/three-vrmを必須にする必要があるか検討し、VRM固有機能をOptional Entry Point / 別Packageへ分離する。
- avatarContextのような共有Singletonを避け、ログ・通知・設定・進捗などは初期化引数やContext Objectでインスタンスごとに注入できる形を検討する。
- Avatar共有用のuserDataメタデータとGLB拡張・独自データ契約を文書化し、Version・上限・未知フィールドの扱いを決める。
- ZIP / unitypackage等の入力は信頼できないデータとして扱い、展開サイズ・エントリ数・パス・圧縮率・処理時間の上限を定義する。
- FBXLoader等のvendorコードの由来・変更点・上流Version・ライセンスを追跡する。
- VRM / PMX / FBX / GLB等のFormat対応と、共通Avatar Runtime / Rig / Expressionの責務を分ける。全形式を一つの巨大Loaderへ集約しない。

## 5. 公開と配布

現状のpackage.jsonでは両PackageともVersionは0.1.0、MIT、ES Module、ワイルドカードExportを採用している。MetaRoom本体はGitHubの特定Commitを参照している。

これはGitHubから直接利用する段階としては機能するが、一般利用者向けの安定した配布・互換性管理が完成したことを意味しない。

検討事項：
- npm等への公開と、GitHub直接参照の使い分け。
- exportsでサポートするEntry Pointを明示し、内部実装への偶発的依存を避ける。
- TypeScript利用者向けの型定義、JSDoc、利用例。
- Node / Browser / Workerの対応範囲と、必要なWeb API。
- Peer Dependency / Optional Dependencyの整理。
- SemVer、CHANGELOG、Deprecation、Security Advisory。
- CIでのTest / Lint / Format / Package dry-run / README example test。
- ライセンス、NOTICE、SBOM、依存更新。
- バンドルサイズ、初期ロード、Tree Shaking、不要なFormat Providerの非ロード。

## 6. 新しいライブラリを作る判断

コードを別Repositoryへ移すこと自体を目的にしない。次の条件が複数当てはまる場合に独立Package化を検討する。

- MetaRoom以外にも具体的な利用者・用途がある。
- 独立した入力・出力・Lifecycleを定義できる。
- MetaRoom固有依存を除去またはAdapterへ隔離できる。
- 独立したテスト・Versioning・保守を行う価値がある。
- 複数のアプリで同じ問題を解決する。

逆に、アプリ内部の数行のHelperや、独立した契約を持たない密結合コードを無理にPackage化しない。

## 7. 未決定事項

- Packageの公開先、公開タイミング、メンテナンス方針。
- Package名・Scope・Versioning方針。
- TypeScript型定義を手書きするか、TypeScript移行するか。
- P2PのTransport / Media / Authority APIの境界。
- AvatarのCore / Format Provider / Renderer Adapterの分割単位。
- Browser / Node / Worker対応範囲。
- MetaRoom本体と独立Packageのリリース連携。
