# World Networks and Portals Research

## 調査目的

MetaRoomのPortalを、同じドメイン内のRoom切替だけでなく、別URL・別ドメイン・別運営者のWorldへ移動する仕組みとして検討する。Minecraft BungeeCord / Velocityのような複数Server Networkを参考にしつつ、MetaRoomでは中央Proxy必須ではない分散接続も比較する。

## BungeeCord：Proxyを介した複数Server Network

資料：
- https://www.spigotmc.org/wiki/about-bungeecord/
- https://docs.papermc.io/velocity/getting-started/

BungeeCordはクライアントと複数のBackend Minecraft Serverの間に位置するProxyとして説明されている。利用者はProxyに接続し、コマンドやPlugin-operated Portal等から異なるBackendへ移動できる。これにより複数Serverを一つのネットワークとして体験できる。

VelocityのGetting Startedでも、Proxy設定に複数Backendの名前と接続先を登録する構成が示されている。

**MetaRoomへの応用**
- Portalが別World Endpointを指す。
- 複数Worldを一つのコミュニティネットワークとして扱う任意Gatewayを提供できる。
- Lobby / Hub Worldから別Worldへ移動する体験を設計できる。

**そのまま採用しない点**
- BungeeCord型Proxyを全World接続の必須経路にしない。各Worldが独立ドメインで運営される場合、Clientが接続先へ直接移動する方式も必要。
- Proxy / Gatewayは接続を中継・振り分ける役割であり、World RuntimeのState Authorityと同一ではない。
- Minecraftの同一プロトコル内Server切替と、MetaRoomの異なるドメイン・認証主体・Runtime実装間の移動は同じ問題ではない。

## Velocity：Forwardingと信頼境界

資料：
- https://docs.papermc.io/velocity/player-information-forwarding/
- https://docs.papermc.io/velocity/security/
- https://docs.papermc.io/velocity/server-compatibility/

VelocityはBackendへプレイヤー情報を転送する方式として、Modern、BungeeCord互換Legacy、BungeeGuardを説明している。公式資料はLegacy forwardingの危険性や、BackendをProxy以外から直接接続できないようにする防御策も説明している。Modern forwardingはMACを使ってProxyを偽装した情報転送を難しくするが、秘密情報の保護やFirewall等の追加対策も必要となる。

**MetaRoomへの応用**
- World間移動時に表示名・Avatar参照・認証済みユーザーID等を渡す場合、接続先が発行者と対象Audienceを検証できる契約が必要。
- Proxyを使う場合、ProxyからBackendへ転送するユーザー情報を署名・検証可能にする。
- 移動元Worldが信頼されていない場合、そのWorldの申告だけでユーザーIDや権限を信用しない。
- 移動元のSession TokenやAuthority権限をそのまま接続先へ渡さない。

**注意点**
- 署名・MACは情報の出所や改ざん検知に役立つが、発行者が信頼できるか、主張内容が正しいかを単独で保証しない。
- MetaRoomの異なる運営者間で共有するID・認証・同意モデルは別途必要。

## MetaRoomの接続方式を比較

| 方式 | 主な特徴 | MetaRoomでの位置づけ |
| --- | --- | --- |
| Direct Handoff | Clientが接続先Worldへ直接接続 | 分散運営に向く基本候補 |
| Gateway / Proxy | Gatewayが複数Worldへの接続を仲介 | 任意の統合ネットワーク |
| Federated Discovery | 独立WorldをDirectoryや相互リンクで発見 | 中央Directory必須にしない発見方式 |

方式は併用できる。Portalが直接Endpointを指定し、必要な運営ネットワークだけGatewayを使う構成が考えられる。

## 追加調査が必要な分野

- WebブラウザーでのOrigin境界、Cross-Origin、Cookie / Storage分離。
- OAuth 2.0 / OpenID Connect等による異なる運営者間の認証連携。
- Signed Assertion、Audience、Expiry、Nonce、Replay防止。
- WebSocket / WebTransport等の接続引き継ぎ。
- URL変更・World ID・Domain Verification。
- ユーザー同意、プライバシー、Guest参加。
- Portal経由の悪意あるURL、Redirect、DNS Rebinding対策。
- World移動中のセッション維持と再接続。

関連：[../world-navigation.md](../world-navigation.md)、[../runtime.md](../runtime.md)、[../distribution-and-authority.md](../distribution-and-authority.md)。
