# Third Room 調査ノート

- 調査日：2026-12-21
- 対象：Third Room / Web Scene Graph（WebSG）
- 位置付け：競合比較だけでなく、既存技術・設計を採用または再利用するための参考資料
- 注意：公開ドキュメントで確認できた内容を記録する。未公開・未実装の構想を実装済みとして扱わない。

## 概要

[Third Room](https://thirdroom.io/) は、Matrixを基盤とするオープンな分散型3D仮想世界プラットフォーム。glTF 2.0を中心とした3Dコンテンツと、Web Scene Graph APIによる実行時の振る舞いを組み合わせ、ユーザーがWorldを作成・共有できることを目指している。

Third Roomは単なる完成済みアプリケーションではなく、独自Clientや他の3DアプリケーションへのWebSG統合も想定している。公式READMEでは、Third Room Clientは可能なClient実装の一つであり、独自のWeb / Native ClientによるProtocol実装を歓迎すると説明されている。また、プロジェクトの一部を他の3D Webアプリケーションで利用する意図も示されている。

## 拡張性

### Web Scene Graph（WebSG）

WebSGは、glTF 2.0のScene Graphを操作するための、Sandbox環境向けWebAssembly / JavaScript API。HTML DOM APIがWebページの要素を操作するように、3D SceneのNodeやResourceを操作することを目指している。

- JavaScriptはQuickJSを使ったWASMコンテキスト内のRuntimeで実行する。
- C等のWASM対応言語からも利用できる。
- Worldのロード・更新などのLifecycle Hookを持つ。
- Node、Scene、Mesh、Material、Light、Texture、Collider、Physics、UI等を操作するAPIがある。
- World内EditorからScriptを編集する方法と、JavaScript / WASMファイルをアップロードする方法が案内されている。
- glTF拡張 `MX_components` でComponentを定義し、ScriptからComponent StoreやQueryを扱える。

WebSGはThird Room専用APIとして閉じるのではなく、Sandbox内で3D環境をスクリプト操作したい他のアプリケーションでも利用できるよう設計されている。Third Roomはその最初の実装と説明されている。

### World / Sceneの制作

- glTF 2.0を基本フォーマットとして利用する。
- glTFを書き出せる外部3D制作ツールを利用できる。
- Unity向けExporterが提供されている。
- World内EditorとScriptアップロードによる拡張方法がある。

公式サイトでは、リアルタイム共同Editor、Scriptable Objects、分散Marketplace等も紹介されているが、参照時点のサイトではComing Soonとして掲載されている。利用可能な実装済み機能と混同しない。

### Client・Runtimeの拡張

- Third Room Client自体はオープンソースで、独自にFork・変更・Self-hostできる。
- Web Clientは静的SPAとして任意のWebホストへ配置できる。
- 独自Web / Native Clientによる相互運用を歓迎している。
- WebSGやプロジェクトの一部を他の3Dアプリケーションへ利用する方向性が示されている。

これはClient実装を差し替えたり、WebSGを他アプリケーションへ統合したりする余地を示す。一方、公開資料だけでは、MetaRoomで考えているような汎用Plugin Manager、Plugin Pack、独立Libraryの配布・依存解決・Lifecycle管理が同じ形で提供されているとは確認できない。WebSGのScript拡張と、アプリケーション全体のPluginアーキテクチャは分けて比較する。

## ネットワーク・運営方式

Third RoomはMatrixを基盤にしている。

- MatrixはIdentity、Room、権限、メッセージ、3D Asset等に利用される。
- Matrix Group VoIP Callsを通じてWebRTCによる音声・ゲーム通信を確立する。
- ネットワーク条件によってTURN等のRelayが必要になる。
- Clientは静的ホストへ配置でき、自分でMatrix Homeserverを運営しなくても既存Homeserverを利用できる。

したがって「自分でClientやHomeserverをホストしなくても使える」は成立するが、「通常のネットワーク共有Worldを完全にサーバー不要で動かせる」とは異なる。ClientのSelf-hostと、マルチユーザー通信のインフラ要件は区別する。

Third RoomはMatrixの分散ネットワーク上でWorldやデータを扱う思想を持つ。MetaRoomのLocalWorldServerを基礎に、Localのみ、P2P、任意RemoteWorldServer、任意外部サービスを選択する構成とは出発点が異なる。

## MetaRoomとの比較

| 観点 | Third Room | MetaRoom v2の方向 |
| --- | --- | --- |
| 主な目的 | Matrixを基盤とした分散型3Dコミュニケーション・共有World | Worldを独立して構築・運営・拡張する汎用基盤 |
| World内Script | WebSGによるJS / WASM | Plugin / Runtime Extension等を検討 |
| 3D Scene操作 | WebSG、glTF、ECS的Component | World / Entity RuntimeとPresentationを分離 |
| Component | glTF拡張とWebSG API | Object / Entity / Component等のモデルを設計中 |
| 3D UI・物理 | WebSG APIにUI、Collider、Physics等がある | Core / Pluginの責務を検討中 |
| 3Dコンテンツ | glTF 2.0中心、Unity Exporter | World / Asset / Avatar Formatを検討 |
| Client | オープンソースClient、独自Client歓迎 | 独立Clientを許容する公開契約を目指す |
| 通信・分散 | Matrixを基盤にしたFederationとWebRTC | Local / P2P / 任意Remote / 外部サービス |
| ローカル単独実行 | 通常のネットワーク利用はMatrix基盤。完全Offline単独利用の対応範囲は要確認 | LocalWorldServerで外部サービスなしの実行をMVP目標にする |
| Plugin Pack / 独立Library | 同等の汎用管理機構は公開資料で未確認 | Plugin、Plugin Pack、独立Libraryを分けて設計 |
| 共同編集 | World内Editor等の方向性。共同Editorは公式サイトでComing Soon表記 | Wikiのような共同編集を用途候補としている |

この表は設計の方向性の比較であり、MetaRoom側の全項目が実装済みという意味ではない。またThird Roomの内部実装や将来計画について、公開資料から確認できない部分は断定しない。

## MetaRoomで参考・再利用を検討できる点

1. **WebSGのAPI設計**  
   Scene Graph、Node、Component Store、Query、Lifecycle Hook、UI、PhysicsのAPI構成を参考にする。MetaRoom独自APIを設計する前に、必要な機能がWebSGで既に解決されていないか確認する。

2. **glTFを中心にした拡張可能なデータ形式**  
   glTF標準と独自Extensionを組み合わせ、3Dコンテンツの持ち運びとRuntime固有情報を分離する考え方を参考にする。

3. **Sandbox内のユーザーScript実行**  
   任意コードをCoreと同じ権限で実行するのではなく、Sandbox、Capability、Resource Limitを持つRuntimeとして扱う考え方を参考にする。

4. **Script APIとアプリケーションPlugin APIの分離**  
   World内のNodeや振る舞いを操作するScript APIと、Client / Runtime / 外部機能を差し替えるPlugin APIは目的が異なる。両方が必要か、境界をどうするかを検討する。

5. **独立Client・他アプリケーションへの再利用**  
   MetaRoomのProtocolやデータ形式を公開するだけでなく、Runtimeの一部を独立Libraryとして利用できる構成を考える際の参考にする。

6. **既存実装の採用も選択肢にする**  
   MetaRoom独自実装を前提にしない。WebSGや関連実装が要件を満たすなら、依存・ライセンス・互換性・保守状況を確認したうえで、そのまま利用する、Adapter経由で利用する、設計だけ参考にする、のいずれも選択肢とする。

Third RoomのGitHub RepositoryはApache-2.0 License。コードを取り込む場合は、対象コード・依存Package・NOTICE等のライセンス条件を個別に確認する。APIや設計思想を参考にすることと、実装コードを再利用することは別の判断とする。

## 現時点の評価・未確認事項

- Third Roomは分散型3D World、World内Script、glTFベースの制作、独自Clientを含む拡張性を既に具体化しており、MetaRoomにとって重要な参考実装である。
- WebSGはMetaRoomのScript / Scene拡張設計と重なる。独自APIを作る前に、WebSGの再利用可能性を検証する価値がある。
- WebSGはScene Graph操作APIであり、それだけでMetaRoomが想定するPlugin Manager、Plugin Pack、独立Library、Local / Remote Runtime全体を代替するものではない。
- Matrix依存を避けたい場合でも、Third RoomのWebSGや3D関連実装の一部を再利用できる可能性はある。ただし、実際の依存関係と切り出しやすさはソースコード調査が必要。
- VRMのネイティブ対応範囲、完全Offlineでの単独利用、共同Editorの現状、Manifold Engineの独立利用範囲は、今回確認した公開資料だけでは断定しない。
- MetaRoomがThird Roomより優れていると先に決めない。既存実装が要件を満たすなら採用し、差が必要な部分だけを開発する。

## 公式資料

- [Third Room 公式サイト](https://thirdroom.io/)
- [Third Room GitHub Repository](https://github.com/matrix-org/thirdroom)
- [Third Room for Developers](https://thirdroom.io/docs/guides/developers)
- [Web Scene Graph Overview](https://thirdroom.io/docs/guides/websg/)
- [WebSG ECS](https://thirdroom.io/docs/guides/websg/ecs.html)
- [WebSG JavaScript API](https://thirdroom.io/docs/websg-js/modules/websg)
- [Self Hosting Third Room](https://thirdroom.io/docs/guides/self-hosting)
