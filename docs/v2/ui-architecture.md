# UI Architecture / HUD

## 1. 目的

Client UIを画面上の部品の集合ではなく、Platform・World・Interactionの責務を持つPresentationとして設計する。常時表示する情報を絞り、プレイヤーの状況・入力方式・画面サイズに応じて必要なUIを提示する。

この文書はUIの分類、所有者、拡張・置換契約を定義する。個々の画面デザインや見た目の仕様はここでは固定しない。

## 2. UIの3分類（方針）

UIは表示場所や見た目ではなく、誰が責任を持ち、何に依存するかで次の3種類に分類する。

### Platform UI

MetaRoom Client / Platformが提供する共通UI。

- メインメニュー、設定、通知
- チャット、参加者、フレンド等の共通ソーシャル機能
- ワールド移動、接続状態、アカウント等のプラットフォーム機能
- 共通の入力ガイド、アクセシビリティ、HUD設定

Worldを変更しても基本的な役割と操作契約は維持する。機能自体をPluginとして提供する場合も、Platform UIとして公開する契約・表示領域・権限は共通化する。

### World UI

特定のWorld / Experienceが提供するUI。

- ワールド独自のHUD、マップ、クエスト、ショップ
- ミニゲームやワールド内システムの操作画面
- ワールド制作者が用意する案内・管理・編集UI

World PackageやWorldが依存するPluginから追加できる。World UIはPlatform UIの所有領域や優先度を暗黙に奪わず、宣言された拡張領域・表示レイヤーを利用する。

### Contextual UI

プレイヤー、対象Object、周囲の状況、利用可能なActionに応じて一時的に表示するUI。

- 椅子の近くで表示する「座る」
- ドアの近くで表示する「開く」
- アイテムの近くで表示する「拾う」
- 選択中のAvatar / Objectに対する操作
- 現在の入力方式に応じた操作ヒント

候補の発見・距離・遮蔽・条件・優先順位は [interaction.md](interaction.md) のInteraction契約に従う。UIは操作候補を表示するPresentationであり、表示されたこと自体を実行権限や操作成功の根拠にしない。実行時にはRuntime / Authorityで再検証する。

この3分類は排他的な画面やウィンドウを意味しない。一つの画面に3種類が同時に存在してよく、同じUIコンポーネントをどの層が所有するかで分類する。

## 3. 表示・情報設計

- 常時表示するHUDは移動など頻繁に使う最小限の操作と重要情報に絞る。
- メニューを開いたときに使う機能と、状況依存で一時表示する操作を常時HUDへ並べない。
- 表示の優先順位は重要度、利用頻度、現在の行動、対象との距離・視線、入力方式を基準に決める。
- 同時に複数のContextual Actionが候補になる場合、対象・視線・距離・操作可能性から選択し、競合を抑制する。候補選択の詳細は [interaction.md](interaction.md) を正本とする。
- UIは画面サイズ、向き、セーフエリア、入力方式に適応する。モバイルでは親指の到達範囲とタッチ領域、PCではポインターとキーボード、ゲームパッドではフォーカス移動を考慮する。
- 操作ヒントは現在利用できる入力方式を示す。スマートフォンにキーボード専用のキー表示を出すなど、利用できない入力を前提にしない。
- ユーザーがHUDの表示・スケール・配置等を調整できる余地を設ける。World側の設定とユーザー側のアクセシビリティ設定の優先関係は別途定義する。

### Message and localization

システム通知（設定、ロード、接続、保存、更新、操作拒否、エラー）と、NPC/AIの台詞・ゲーム演出・物語を区別する。前者は簡潔で中立的な文体を使い、過度な口語・感嘆符・絵文字や曖昧な呼びかけを避ける。後者は体験のために必要な文体を自由に選べる。技術的な障害はゲーム内で発生しても原則としてシステム通知として扱う。

- 状態ラベルは短く（「接続中」「保存完了」）、説明文は自然な丁寧体など一貫した文体で、何が起きたか・利用者ができる対処を示す。不明な原因を断定しない（例: 「更新に失敗しました。通信状態を確認してください。」）。
- 通信・保存・公開APIは翻訳済みの表示文字列を判定条件にしない。必要な境界では安定した理由コード、パラメータ、再試行可否を返し、既存のi18nで表示する。単純な内部関数まで共通Result型・例外階層を強制しない。
- 既存の言語ファイルと名前空間を再利用し、Core/Pluginごとのキー衝突、未翻訳・引数不一致、長文・文字方向・フォント欠落を検証する。独自Worldの文体をPlatformに押し付けない。
- 利用者向け通知と開発者向け詳細（原因・Stack・関連ID）を分ける。診断の表示・コピーは認証情報、個人データ、署名付きURL等を必要以上に含めない。繰り返し発生する通知は重複を抑制し、必要なエラーを隠さない。

アクセシビリティでは、キーボード/タッチによる設定・退出・復旧、Focus復帰、読み上げ可能な重要通知、色・音だけに頼らない手掛かり、減少モーション、文字拡大時の欠落を最低限検証する。ゲーム固有の演出と利用者の安全・アクセシビリティ設定が衝突する場合の優先関係は明示する。

## 4. 標準UIの置換とPlugin拡張（方針）

標準UIは固定のCore実装に閉じ込めず、公開UI契約を通じてPluginが追加・非表示・置換できる構成を目指す。現行実装で一部可能なUI拡張を、Platform UI全体へ段階的に広げる。

### 置換の単位

置換は画面全体だけでなく、機能またはUI領域単位で宣言できるようにする。

- **Add**：既存UIに項目・パネル・Widgetを追加する。
- **Hide**：指定した標準UI要素を表示しない。
- **Replace**：指定した標準UIの責務を、Pluginが提供するUIで置き換える。
- **Full Shell Replacement**：標準Platform UIのShell全体を独自UI Providerに置き換える。

Full Shell Replacementでは、メニュー、ナビゲーション、共通HUD等の標準表示をまとめて置き換えられる。標準UIの一部だけを残す構成も可能とする。ブラウザーやOSが提供する権限確認・ファイル選択等の外部UIは置換対象に含めない。

### Provider契約

UI領域を置き換える場合の契約を定める。一般Plugin間の関数呼出にRegistryやProxyを追加する趣旨ではない。

- 標準UIも置換可能なDefault UI Providerとして扱う。
- Pluginは提供するUI領域・機能ID、必要Capability、対応入力方式を宣言する。
- 置換対象とする標準UI IDを明示し、無関係なUIを暗黙に隠さない。
- 同じ置換対象を複数Pluginが提供した場合の優先順位・競合解決を定義する。暗黙のロード順依存にはしない。
- Provider停止・ロード失敗時の復帰先を定義する。Default Providerへ戻すか、機能を利用不可として診断するかは置換範囲と必須性に応じて扱う。
- UI ProviderのUnload時は、登録した画面、入力ハンドラ、Listener、Task、Focus、Overlay、リソースを解放する。
- UIの置換は表示・入力の責務を移すものであり、World State、WorldAction検証、Authority、権限をPluginへ暗黙に移譲しない。

### 完全置換時の境界

独自Shellが標準UIを全て置き換えても、World RuntimeやCoreの状態・権限モデルは維持する。Pluginは公開APIを通じて必要な操作を要求し、共有状態の変更は通常のWorldAction / Authority経路を通す。

独自UIを提供しないWorldではDefault UI Providerを利用する。特定の用途でUIを完全に表示しない構成も許容するが、再表示・設定変更・接続終了などの復帰経路をどう提供するかはClient設定と起動モードで定義する。

## 5. Core / Plugin / Worldの責務

| 主体 | 責務 |
| --- | --- |
| Core UI Host | UI Providerの登録・選択、表示レイヤー、入力/Focus統合、Lifecycle、診断 |
| Default UI Provider | 標準Platform UIの表示・操作 |
| Platform Feature Plugin | チャット、フレンド、参加者等の機能と必要なUI |
| World UI Provider | World固有の画面・HUD・Widget |
| Contextual UI Presenter | Interaction候補を入力デバイスに適したPromptへ変換 |
| World Runtime / Authority | Actionの条件・権限・共有状態変更を検証・確定 |

Core UI Hostは個別画面の全てを実装する場所ではなく、Providerを接続するための基盤とする。UIだけで完結するローカル表示と、RuntimeへのWorldActionが必要な操作を区別する。

## 6. 未決定事項

- UI Provider API、UI ID / Slot / Regionの命名とVersion
- Platform機能PluginとDefault UI Providerの分割単位
- Full Shell Replacement時の起動・復帰・緊急操作の提供方法
- Provider競合時の優先順位、ユーザー選択、World指定の扱い
- World UIの権限、隔離、DOM / Canvas / Three.js Overlayの公開範囲
- Plugin UIのSandbox、入力捕捉、Focus管理、Resource Limit
- UI設定の保存先とWorld / User / Device間の優先順位
- UIのローカライズ、アクセシビリティ、テスト用Automation契約

## 7. 参考資料

設計判断の背景と外部プラットフォームの比較は [research/ui-and-hud-architectures.md](research/ui-and-hud-architectures.md) を参照。
