# Night Hotel plugin

ゲームの仕様とワールド実装は [rooms/night-hotel](../../rooms/night-hotel/README.md) を参照。

このプラグインはホテルの進行、操作と通信を担当する。ワールド側が提供する決定的な部屋構成、モデルおよび当たり判定を使用する。

- `index.js`：Metaroomとの接続、部屋の生成タイミング・操作・同期、参加・退出。
- `game.js`：ホストの状態機械、進行条件、怪異の判定、アイテム・協力プレイのルール。
- `guidance.js`：ノーマルの案内の言い換え（目的、隠れ方、鍵の使い方）。
- `save.js`, `results.js`：中間地点・リザルトの保存。
- `companion-game.js`：AIの仲間のゲーム行動。
- その他：HUD、タッチ操作、失敗演出、音響、操作補助、アバター動作。

[UI設計](UI-DESIGN.md) / [素材クレジット](../../rooms/night-hotel/CREDITS.md)
