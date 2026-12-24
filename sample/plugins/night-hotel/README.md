# Night Hotel plugin

ゲームの仕様とワールド実装は [rooms/night-hotel](../../rooms/night-hotel/README.md) を参照。

このプラグインはホテルの進行、操作と通信を担当する。ワールド側が提供する決定的な部屋構成、モデルおよび当たり判定を使用する。

- `index.js`：Metaroomとの接続、部屋の生成タイミング・操作・同期、参加・退出。
- `game.js`：ホストの状態機械、進行条件、怪異の判定、アイテム・協力プレイのルール。
- `api/`：他のホラーステージからもインポートできる共通処理（下表）。`api/index.js` が入口。ゲームの状態とワールドの生成は含まない。
- `guidance.js`：ノーマルの案内の言い換え（目的、隠れ方、鍵の使い方）。
- `save.js`, `results.js`：中間地点・リザルトの保存。
- `companion-game.js`：AIの仲間のゲーム行動。
- その他：HUD、タッチ操作、失敗演出、音響、操作補助、アバター動作。

## api/

| モジュール | 内容 |
|---|---|
| `stage-actor.js` | `createStageActor(player)`：プレイヤーの配置（`place`）、自動の歩行（`walkTo`）、経路の確認（`approachClear`）、位置のある音の音量と左右（`hear`） |
| `spectator-view.js` | `createSpectatorView(player)`：脱落後の観戦カメラ。写真モードにも対応する |
| `fear.js` | 局面ごとの恐怖の強さ（`fearLevel`）、震えと視線（`fearPose`）、表情（`createFearExpression`） |
| `stamina.js`・`exhaustion.js` | スタミナと、息切れの動作（`playExhaustion`） |
| `inventory-slots.js`・`stamina-meter.js` | 持ち物の枠（`createInventorySlots`）、数字キーによる選択（`registerSlotKeys`）、スタミナの表示（`createStaminaMeter`） |
| `shared-game.js` | `SharedGame`：ホストが進めるゲームを `context.entities` で共有する基底クラス。進行の共有と、結果の通知を受け持つ |
| `views.js` | 端末のタブ、難易度の比較表、中間地点の一覧、結果画面の骨組み（`tabbedView`・`modeTable`・`slotGrid`・`resultBody`・`resultActions`） |
| `room-camera.js` | `createRoomCamera()`：部屋の壁を越えない3人称カメラ |
| `touch-ui.js`・`sound.js` | タッチ操作のボタン、効果音と環境音 |
| `failure-sequence.js`・`hud.js` | 失敗演出の時間軸と表示、案内の表示 |
| `difficulty.js`・`checkpoint-store.js` | 難易度ごとの警告時間と誤選択の抽選、中間地点の保存 |
| `interaction-assist.js`・`connection-watch.js` | 操作の距離と障害物の判定、ホストの応答の監視 |

局面の名前は `waiting`・`warning`・`passing`・`rebound`・`chase-intro`・`chase`・`failed` とする。恐怖の強さを `multiplayer:action` の `hotelFear` と `hotelGaze` に入れると、ほかの参加者の画面にも表示される。使用例は [which-shoji](../which-shoji/index.js) を参照。

APIのスタミナは既存の動作IDを既定値とし、別のゲームは必要に応じて `actionId` を指定できる（対応するアニメーション登録・同期は各ゲーム側の責務）。ゲーム進行・難易度・怪異・AIやリザルトは現時点ではホテル固有のままにする。チェックポイントの保存先と対象番号は各ゲームから指定する。

[UI設計](UI-DESIGN.md) / [素材クレジット](../../rooms/night-hotel/CREDITS.md)
