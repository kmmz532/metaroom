# Third Room

- 調査日：2026-12-21
- 位置付け：分散型3D Worldの参考実装。競合比較に加え、技術の再利用候補として調査。

[Third Room](https://thirdroom.io/) は、Matrixを基盤とするオープンな3D仮想世界プラットフォーム。glTF 2.0による3Dコンテンツと、Web Scene Graph（WebSG）によるScript拡張を提供する。

## 対応端末

- **スマートフォン：実機確認で利用不可**。2026-12-21、ユーザーがスマートフォンからアクセス。ページ自体は開いたが、操作できず利用できなかった。
- 公式GitHubの初期MVP仕様では、Mobile / Touchscreen support は対象外とされている。現行版の対応状況について公式の明確な更新情報は確認できていない。

## 主な拡張機能

- **WebSG**：JavaScript / WebAssemblyからScene Graphを操作するAPI。Node、Component、Resource、UI、Physics等を扱える。
- **Script実行**：QuickJSを使ったSandbox内でJavaScriptを実行でき、WASMモジュールも利用できる。
- **Component**：glTF拡張 `MX_components` でComponentを定義し、ScriptからStoreやQueryを扱う。
- **コンテンツ制作**：glTF 2.0を基本形式とし、外部3DツールやUnity Exporterを利用できる。
- **Client**：Clientはオープンソース。独自Web / Native Clientや、他アプリケーションへのWebSG統合も想定されている。

WebSGはThird Room専用に閉じたAPIではなく、他の3Dアプリケーションでも利用できることを目指している。

## ネットワーク

- MatrixをIdentity、Room、権限、メッセージ、Asset等に利用する。
- WebRTCでリアルタイム通信を行い、接続環境によってTURN Relayが必要になる。
- Clientは静的ホストに配置でき、Matrix Homeserverは既存のものを利用できる。

そのため、自分でサーバーを運営せずに利用することはできるが、通常のマルチユーザー利用が完全にサーバー不要というわけではない。

## Metaroomとの関係

| 観点 | Third Room | Metaroom v2の方向 |
| --- | --- | --- |
| World内拡張 | WebSG（JS / WASM） | Script / Plugin |
| 3D形式 | glTF 2.0 | World / Asset形式を検討 |
| Client | 独自Clientを実装可能 | 独立Clientを想定 |
| 通信 | Matrix + WebRTC | Local / P2P / 任意Remote |
| 拡張単位 | Scene・Script中心 | Core / Plugin / Plugin Pack / Library |
| 実行形態 | Matrixを利用するネットワーク構成 | Local単独実行から開始する構成 |

## Metaroomで参考にする点

- **WebSG**：Scene操作API、Component、Query、Lifecycle Hookの設計。
- **glTF拡張**：標準形式を維持しながらRuntime固有情報を追加する方法。
- **Sandbox**：ユーザーScriptをCoreから隔離して実行する方法。
- **APIの分離**：World内Script APIと、Client / Runtimeを拡張するPlugin APIの役割分担。
- **既存実装の再利用**：独自実装にこだわらず、WebSG等をそのまま利用・Adapter経由で利用する可能性も検討する。

WebSGはScene Graph操作の仕組みであり、Plugin Packや独立Libraryの配布・依存管理まで同じように提供するものではない。Script拡張とアプリケーション全体のPlugin機構は分けて考える。

## 未確認事項

VRMのネイティブ対応範囲、完全Offlineでの単独利用、共同Editorの実装状況、Manifold Engineの独立利用範囲は、今回確認した公開資料だけでは判断できない。公式サイトでComing Soonとされている機能は、実装済み機能として扱わない。

## 公式資料

- [公式サイト](https://thirdroom.io/)
- [GitHub](https://github.com/matrix-org/thirdroom)
- [Developers](https://thirdroom.io/docs/guides/developers)
- [WebSG Overview](https://thirdroom.io/docs/guides/websg/)
- [WebSG ECS](https://thirdroom.io/docs/guides/websg/ecs.html)
- [WebSG JavaScript API](https://thirdroom.io/docs/websg-js/modules/websg)
- [Self Hosting](https://thirdroom.io/docs/guides/self-hosting)
