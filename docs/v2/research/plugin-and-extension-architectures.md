# Plugin・拡張アーキテクチャ調査

## PukiWiki：標準機能を含むPlugin中心の構成

資料：
- PukiWiki README: https://github.com/pukiwiki/pukiwiki
- PukiWiki公式: https://pukiwiki.osdn.jp/
- 構造解説（補助資料）: https://deepwiki.com/pukiwiki/pukiwiki/10-plugin-architecture

PukiWikiのREADMEには70を超える標準添付Pluginが記載されている。ブロック型、インライン型、アクション型という呼び出し形式があり、ページ表示(read)、RSS、ページ名変更(rename)などもアクション型Pluginの例として挙げられている。

**MetaRoomへの応用候補**
- 標準UIや標準操作の多くを公式Pluginとして提供する。
- UI拡張、ワールド操作、ゲームルール、アセット連携など、目的に応じた拡張入口を用意する。
- CoreはPluginの登録・依存解決・ライフサイクル・権限・最低限のデータ契約に集中する。
- Pluginが無効でもCoreが起動し、管理・診断できるようにする。

**注意点**
- PukiWikiのPHP関数規約をそのまま3D Runtimeに適用する必要はない。
- MetaRoomは非同期処理、長寿命状態、ネットワーク、描画、権限、複数Runtimeを扱う。
- 標準PluginがCore内部の非公開関数に依存すると、外部Pluginとの公平性や互換性を損なう。
- Plugin化しすぎると起動順序・依存関係・デバッグが複雑になる。

## Paper / Minecraft Server Plugin

資料：
- How plugins work: https://docs.papermc.io/paper/dev/how-do-plugins-work/
- Adding plugins / セキュリティ: https://docs.papermc.io/paper/adding-plugins/
- Paper plugins: https://docs.papermc.io/paper/reference/paper-plugins/

Paper Pluginにはエントリーポイントとライフサイクルがあり、ロード・初期化・有効化・無効化・終了処理を区別する。PaperはPluginがサーバーと実行マシンに広い権限を持つことを警告し、信頼できる提供元から導入するよう注意している。新しいPlugin Loaderでは依存関係や循環ロードの扱いも明示されている。

**MetaRoomへの応用候補**
- lifecycleを discover → resolve → load → initialize → enable → disable → dispose として定義する。
- 依存関係を宣言させ、循環依存やバージョン競合を検出する。
- disable時にHook、イベント購読、UI、タスク、状態所有権、アセット参照を解放する。
- Pluginの信頼レベルと権限を可視化する。

**注意点**
- JavaのクラスローダーやPaper固有APIをそのまま採用しない。
- ブラウザー内PluginとRemote Server Pluginでは実行権限・隔離方式が異なる。
- JavaScript Pluginを安全に隔離できると安易に考えない。Worker、iframe、サンドボックス、権限ブローカー等は脅威モデルと合わせて検証する。
- Hot Unloadは参照・非同期タスク・外部リソースが残ると危険。安全な停止・再起動単位を限定する案も比較する。

## Minecraft Mod / Data Pack

調査対象：
- Fabric: https://fabricmc.net/
- NeoForge: https://neoforged.net/
- Minecraft Wiki: https://minecraft.wiki/

調査する論点：
- LoaderとAPIの責務分担
- Mod間の依存関係と互換性
- イベントやMixinによる内部動作への介入
- Data Packの宣言的データ駆動拡張
- クライアント専用 / サーバー専用 / 共通Modの区別
- バージョン更新時の破壊的変更と移行

**MetaRoomへの応用候補**
- 公開Plugin APIを基本とし、足りない場合に低レベルRuntime Extensionを用意する。
- Mixin-like介入は対象バージョン、適用順、競合、権限、失敗時の復旧方法を管理する高度な機能とする。
- 宣言的なWorld / Asset Packageと、実行コードを含むPlugin Packageを分離する。

**注意点**
- Mixinは強力だが内部実装への依存が強く、更新時に壊れやすい。
- 他Pluginの内部処理を書き換える拡張を無制限に許可すると競合・デバッグ不能・セキュリティ問題につながる。
- 通常APIで可能な操作を優先し、内部Patchを通常の拡張手段にしない。

## MetaRoom向け暫定仮説

- CoreにはPlugin Loader、ライフサイクル、依存解決、権限の基本機構、公開APIのバージョン契約を置く。
- UI、編集、インベントリ、チャット、ゲームルール等は標準Plugin候補とする。
- Pluginは必要なRuntime（Client / World / Authority / Persistence等）と必要権限を宣言する。
- Pluginがない状態で起動・復旧・診断できる最小Core UIを確保する。
- Mixin-like Patchingは公開APIで解決できないユースケースが実証されてから検討する。

関連：[../extensions.md](../extensions.md)、[../vision.md](../vision.md)。
