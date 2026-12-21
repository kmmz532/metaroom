# UI / HUD Architecture Research

MetaRoom v2のPlatform UI、World UI、Contextual UI、および標準UIの置換方式を検討するための資料。

## 1. Roblox

### Default UIの無効化・置換

RobloxはCoreGuiとしてゲームメニュー、PlayerList、Backpack等の共通UIを提供する。Creator向けAPIでは、標準UI要素ごとに有効・無効を切り替えられる。開発者が不要なUIを隠し、独自UIへ置き換えることを公式に案内している。

- [Disable default UI](https://create.roblox.com/docs/players/disable-ui)
- [CoreGui API](https://create.roblox.com/docs/reference/engine/classes/CoreGui)
- [StarterGui API](https://create.roblox.com/docs/reference/engine/classes/StarterGui)

これはMetaRoomの標準UIをPluginから置換可能にする設計の直接的な参考になる。ただし、RobloxのAPIがMetaRoomのProvider方式と同じ内部構造であるとは限らない。

### Contextual UI

ProximityPromptは、ドア・スイッチ・ボタン等の近くで操作可能な対象とActionを提示する。Keyboard、Gamepad、Touchに対応する入力表示を持ち、距離・視線・排他性・Hold Duration等を設定できる。StyleをCustomにすると標準Prompt表示を止め、開発者が独自表示を実装できる。

- [Proximity prompts](https://create.roblox.com/docs/ui/proximity-prompts)
- [ProximityPrompt API](https://create.roblox.com/docs/reference/engine/classes/ProximityPrompt)
- [ProximityPromptStyle](https://create.roblox.com/docs/reference/engine/enums/ProximityPromptStyle)

MetaRoomでは、候補の選択・遮蔽・距離・実行時再検証をInteraction Runtimeに置き、Promptの見た目と入力表現をContextual UI側に分ける。

### UI / UXとAdaptive Design

Roblox公式ガイドは、プレイヤーの役割、位置、所持アイテム等によって重要な情報や操作が変わるため、状況に応じてボタン・情報を入れ替えることを推奨している。また、タッチ・ゲームパッド・キーボード・マウス、画面サイズ・向きに応じた入力表示とレイアウト適応を扱う。

- [UI and UX design](https://create.roblox.com/docs/production/game-design/ui-ux-design)
- [Adaptive design guidelines](https://create.roblox.com/docs/production/publishing/adaptive-design)

## 2. VRChat

VRChatはQuick Menu、Main Menu、Action Menuなど、操作頻度や目的に応じたメニューを分けている。Action Menuはエモートやアバター機能等のクイックアクセスに使われ、ユーザーがBindingsを変更できる。

- [Action Menu](https://docs.vrchat.com/docs/action-menu)

MetaRoomでは、常時HUD、Platformメニュー、状況依存Actionを混ぜず、役割に応じて表示経路を分ける参考とする。VRChatのメニュー分類をそのままMetaRoomのUI分類として採用するわけではない。

## 3. MetaRoomへの応用

| 外部事例 | 確認できる設計 | MetaRoomへの応用 |
| --- | --- | --- |
| Roblox CoreGui | 標準UIを要素単位で無効化できる | Default UI ProviderとHide / Replace |
| Roblox ProximityPrompt | 近接状況に応じたPrompt、入力方式別表示、Custom UI | Contextual UIとInteraction Runtimeの分離 |
| Roblox Adaptive Design | 入力方式・画面サイズ・向きに応じた適応 | Client UIの入力・Viewport適応 |
| VRChat Menus | 用途・操作頻度に応じたメニュー分割 | Platformメニューとクイック操作の分離 |

## 4. 設計上の注意

- 外部製品の公開APIから確認できる範囲と、内部実装の推測を分ける。
- 標準UIを隠すAPIだけでは、置換後の入力・Focus・Lifecycle・競合解決までは保証されない。MetaRoom側ではUI Provider契約として定義する。
- Contextual Promptが表示されたことと、Actionを実行できることは別。実行時にRuntime / Authorityで再検証する。
- UIをPluginで置き換えても、World Stateや権限検証を置き換えない。
