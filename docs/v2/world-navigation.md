# World Navigation / Federation / Portal

## 1. 目的

MetaRoomのWorldを一つのWebサイト・ドメイン・運営者の内部に閉じず、別のURL・ドメインで運営されるWorldへ、ワールド内のPortalから移動できる仕組みを検討する。

例えば、あるMetaRoomのロビーにPortalを置き、別ドメインで運営されるコミュニティのMetaRoomへ移動する。ユーザーにとっては同じプラットフォーム内の別部屋へ移るような体験を目指すが、接続先のWorld Runtimeや運営者は独立していてよい。

現行sampleには「電研部室」のMetaRoomへ移動するPortalの例がある。`world-link` Pluginがブラウザーのページ遷移で移動し、到着場所・出発元・（指定時は）設定と標準アバターを引き継ぐ。移動先のコードは移動先のページで動く。これは現行の体験・実装を確認する起点とし、v2で必要となる外部ドメイン間の接続契約や安全性が既に完成しているとはみなさない。

2026-12-24に、World間の移動はブラウザーのページ遷移（`world-link`）を標準と決定した。移動先のコードは移動先のページで動作するため、運営者間でコードとデータを隔離できる。同じ画面のまま接続先を切り替える方式は後の候補とし、以下の4章以降はその検討資料とする。

## 2. Minecraft BungeeCord / Velocityとの関係

BungeeCordは複数のMinecraft Serverの前段に立つProxyで、プレイヤー接続をBackend Serverへ中継し、PortalやPlugin操作によるServer間移動を実現する考え方を持つ。Velocityも同種のProxyとして複数Backendへの接続やプレイヤー情報の転送を扱う。

MetaRoomが参考にするのは「複数の独立したワールドを、一つのネットワークとして行き来できる」という体験と接続管理の考え方である。

ただし、MetaRoomのPortalは必ずしもBungeeCordのような中央Proxyを経由する必要はない。別ドメインのWorldへクライアントが直接接続する方式を基本候補とし、複数Worldを統合運営したい場合には任意のNetwork Gateway / Coordinator / Proxyを置ける構造を検討する。

## 3. 用語を分ける

- **World**：接続・参加する論理的なワールド。
- **World Endpoint**：World Runtimeへ接続するためのURL / 接続先情報。
- **Portal**：World内に置かれる移動UI・Object。接続先Worldを示す。
- **World Network**：複数Worldを一つのコミュニティや運営ネットワークとして関連付けたもの。
- **Coordinator / Directory**：Worldの発見、メタデータ、接続先解決などを補助するサービス。
- **Gateway / Proxy**：クライアントと複数World間の接続を中継・振り分ける任意の構成要素。
- **Federation**：異なる運営者・ドメインのWorldが、共通プロトコルと相互信頼ポリシーに従って連携する考え方。

Portalは接続先Worldへの参加遷移を開始し、接続、認証、ロード、必要な情報の引継ぎを扱う。

## 4. 基本的な遷移フロー（候補）

1. PortalにWorld IDまたはWorld Endpointを設定する。
2. クライアントが接続先の公開Manifest / Discovery情報を取得する。
3. Core Protocol Version、必要Runtime機能、認証方式、接続方式などを確認する。
4. ユーザーに接続先のドメイン・運営者・必要権限・追加ダウンロードを表示する。
5. 接続先へ接続し、認証・参加許可を得る。
6. 接続先Runtimeから初期Snapshotを受け取り、Worldをロードする。
7. 接続成功後、元Worldの参加状態を終了または保留状態にする。
8. 必要なら戻り先PortalやReturn Locationを保持し、帰還できるようにする。

接続失敗時に元Worldへ戻る・元WorldのSessionを維持する方法も必要。接続先Worldのロード完了前に元Worldを切断するかどうかは未決定。

## 5. 移動モデルの候補

### 5.1 Direct Handoff

現在のClientが接続先World Endpointへ直接接続する。

利点：
- 中央Proxyが必須ではない。
- 各Worldが独立して運営できる。
- ブラウザー単体・個人運営のWorldにも適用しやすい。

課題：
- 接続先ごとに認証・互換性・ネットワーク制約が異なる。
- Worldを移る際に接続・ロード待ちが発生する。
- 元Worldと接続先World間のユーザー情報引き継ぎを安全に行う必要がある。

### 5.2 Gateway / Proxy Network

任意のGatewayが複数Worldへの接続を仲介する。BungeeCord / Velocityに近い構成。

利点：
- 複数Worldを一つのネットワークとして運営しやすい。
- 共通認証、接続先選択、参加制限、負荷分散を集約できる可能性。
- クライアント側の接続先管理を単純化できる。

課題：
- Gatewayが単一障害点・運営上の集中点になり得る。
- GatewayがWorld状態のAuthorityまで持つ必要はない。Transport ProxyとWorld Runtimeを区別する。
- 外部運営者のWorldをGateway配下に置く場合、信頼・認証・転送情報の検証が必要。

### 5.3 Federated Discovery

各Worldが独立運営を保ちつつ、公開Directoryや相互リンクによって発見・接続する。

利点：
- 単一の中央カタログを必須にしない。
- 各運営者が自分のWorld情報と公開範囲を管理できる。
- Portalに直接Endpointを指定するだけでも動作する。

課題：
- Worldの移転・URL変更・停止をどう発見するか。
- なりすまし、悪意あるEndpoint、古いManifestへの対策。
- 複数Directoryの信頼性と重複情報の扱い。

これらは併用可能。Portalから直接接続しつつ、必要な運営者だけGatewayやDirectoryを利用できる構成が候補。

## 6. 引き継ぐ情報と引き継がない情報

移動時に引き継げる可能性がある情報：
- 移動元World ID / Endpoint
- Portal ID / Return Location
- 表示名や公開プロフィール等、接続先が受け入れるユーザー情報
- 接続先が明示的に受け入れるAvatar参照
- ユーザーが同意した移動コンテキスト

無条件に引き継がないもの：
- 移動元WorldのAuthority権限
- 移動元のSession Tokenや管理者権限
- 移動元Worldの内部Stateや秘密情報
- 接続先が検証していないアイテム所有権・通貨・実績
- 任意のPluginオブジェクトやJavaScript実行状態

World間で同じユーザーを識別する方法、認証情報の委任、プライバシーと同意は独立した仕様として定義する。移動元が発行した情報は接続先が検証できる形式・発行者・有効期限・Audienceを持つ必要がある。署名付き情報でも、接続先が信頼する発行者でなければ信用してはならない。

## 7. Protocol / Discoveryの候補

将来のWorld Endpoint Manifestに含める候補：
- World ID、表示名、運営者
- Canonical Endpoint / 接続URL
- Protocol Version / Schema Version
- 対応する認証方式
- 対応Runtime機能・必要Plugin API
- 必要なPackage / Asset
- 公開状態、参加条件、年齢・アクセス制限等のポリシー
- 有効期限、署名、発行者情報

URLだけで全てを決めず、World IDとEndpointを分ける。ドメイン移転時にWorld IDを維持するか、別Worldとして扱うかを検討する。

## 8. セキュリティと運営境界

- Portalを設置したWorld運営者は、接続先Worldの運営者と同じ権限を持つわけではない。
- 接続先から取得したPluginやAssetを、ユーザーの明示的な許可なく自動実行しない。
- 接続先Worldは移動元Worldの認証情報を自由に取得できない。
- Endpoint解決時のHTTPS、証明書、Redirect、DNS Rebinding等を考慮する。
- Gatewayがユーザー情報を転送する場合、転送先、項目、署名、秘密鍵管理を定義する。
- World間移動とWorld間データ共有は別の機能として扱う。
- 悪意あるPortal、偽装World、類似ドメイン、接続先の急な変更をユーザーに分かる形で示す。

## 9. 未決定事項

- Portalの接続UXと接続中の表示。
- 接続先World Manifest / Discovery形式。
- World IDとドメイン変更の扱い。
- 認証連携・Guest参加・アカウント連携。
- 移動時のAvatar / Profile / Return Location引き継ぎ。
- 元World Sessionの維持・切断・再接続。
- Gateway / Proxyをどのレイヤーで実装するか。
- 複数Gateway・Directory間の信頼モデル。
- 接続先Plugin / Assetの事前取得とユーザー同意。
- World間移動の監査ログ・レート制限・不正対策。

## 参考資料

- [About BungeeCord (SpigotMC)](https://www.spigotmc.org/wiki/about-bungeecord/) — Proxyを介した複数Server接続とPortal / Pluginによる移動の概念。
- [Velocity Getting Started](https://docs.papermc.io/velocity/getting-started/) — Proxyに複数Backend Serverを登録する構成。
- [Velocity Player Information Forwarding](https://docs.papermc.io/velocity/player-information-forwarding/) — ProxyからBackendへプレイヤー情報を安全に転送する際の方式と注意点。
- [Velocity Security](https://docs.papermc.io/velocity/security/) — Backendを直接公開しないこと、Proxy forwardingとFirewall等の防御。
- [Velocity Server Compatibility](https://docs.papermc.io/velocity/server-compatibility/) — ProxyとBackendの互換性、Proxy chainingの制約。

## ローカル部屋間の遷移（方針）

現行のWhich Shojiでは、庭園の入口は `portal:enter` でゲームを初期化し、場所メニューは部屋IDのみを変更して庭園側の座標を設定していた。座標系と初期化の経路が分離しているため、ロビーに入れず暗い空間が表示された。

v2では物理Portal、場所メニュー、再スポーン、招待等を同じ遷移要求に統合する。要求は `Destination { worldId, roomId, spawnId }` を指定し、座標・向き・初期状態は到着側が解決する。Doorのアニメーションやロード表示は要求方法に応じたPresentationとし、論理的な入退室の状態遷移・検証は共通にする。

- 遷移先の存在、参加条件、Spawnの床・衝突・空間範囲、必要なStateを検証する。
- 遷移中は重複要求を防ぎ、元部屋の操作・姿勢・ゲームセッション・描画プロファイルを終了または保留する。
- 遷移先の準備後に現在RoomとSpawn/Stateを整合した状態で確定する。失敗時は元の安全な位置・参加状態を維持するか、明示的な復旧先を返す。
- 同じDestinationを異なるUIから選んでも同じ初期状態・参加規則になることを、自動テストで確認する。マルチ参加・途中離脱・再挑戦・不正なSpawnも対象とする。
