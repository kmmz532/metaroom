# MetaRoom v2 設計資料

MetaRoom v2の将来設計をまとめる場所。ここに記載した内容は、明示的に「現行実装」としたものを除き、実装済み機能ではない。

## 文書の読み方

- **方針**：現時点で採用したい方向。
- **候補**：比較・実験を経て決める。
- **未決定**：まだ結論を出していない。
- **現状**：現在のコードで確認できること。

各テーマの詳細・未決定事項は担当文書を正本とする。同じ説明を複数文書で管理せず、必要な場合は相互リンクで参照する。

## 設計資料

| 文書 | 担当範囲 |
| --- | --- |
| [vision.md](vision.md) | ビジョン、設計の柱、判断基準、将来の体験 |
| [architecture.md](architecture.md) | Client / World Runtime、Local / Remote、Command、Authority、P2P |
| [world-model.md](world-model.md) | World、Room、RoomGroup、SubRoom、Area、空間所属 |
| [object-model.md](object-model.md) | Object、Entity、AvatarEntity、ObjectGroup、Prefab |
| [physics-and-collision.md](physics-and-collision.md) | 3D移動、衝突、Character Controller、物理方式の比較 |
| [extensions.md](extensions.md) | Plugin API、依存関係、Runtime Extension、Mixin-like Patching、Plugin Pack |
| [core-boundaries.md](core-boundaries.md) | Core / Plugin / 外部サービスの責務、Avatar RuntimeとProvider |
| [content-and-distribution.md](content-and-distribution.md) | World / Asset / Avatar / Plugin Packageと配布 |
| [replication-and-presentation.md](replication-and-presentation.md) | State同期、アニメーション、Seed、パーツ状態 |
| [world-navigation.md](world-navigation.md) | Portal、World間接続、Gateway、Federation |
| [source-layout.md](source-layout.md) | `src/` の責務別構成と段階的な移行案 |
| [libraries.md](libraries.md) | MetaRoom外でも利用できる独立Libraryの設計・既存Packageの棚卸し |

## タスク・MVP

- [task.md](task.md)：調査・設計・実装タスク、移行順序、MVP候補と完了条件。

## Research

外部の論文、公式資料、実装事例、技術記事は [research/README.md](research/README.md) にまとめる。Researchは設計判断の根拠候補であり、そのままMetaRoomの仕様を意味しない。

## 現行実装の調査資料

- [現行アーキテクチャ](../architecture.md)
- [現行 Object Model の調査](../object-model.md)
- [現行 World Runtime の設計メモ](../world-runtime.md)
- [Git履歴・状態所有者・性能のレビュー](../design-review-and-history.md)

これらは現行実装の記録であり、v2の仕様の正本ではない。
