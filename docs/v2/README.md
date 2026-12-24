# Metaroom v2 設計資料

v2の設計方針・候補・タスクを管理する。個別仕様の正本は担当文書とし、同じ説明を複数箇所に書かない。

## 状態の表記

- **方針**：現時点で採用する方向。
- **候補**：比較・実験して決める。
- **未決定**：結論が出ていない。
- **現状**：現行コードで確認した内容。

このディレクトリは将来設計の資料であり、明記がない限り実装済み機能を示さない。

## 最短の参照経路

- [現行とv2の差分](current-state.md)：何ができ、何が未実装・未検証か。
- [MVP](mvp.md)：誰に何を提供するか、範囲と受入条件（候補）。
- [TASK](task.md)：依存関係、優先キュー、次の実作業。
- [基準World・初回計測](baseline.md)：現行の再現ケース、実測値と未検証事項。
- [開発容易性・保守性・性能](maintainability.md)：Git履歴から見える複雑化、改善仮説と比較方法。

実装前に関連する担当仕様だけを開く。設計候補を実装済みと扱わない。

## 文書を増やす前に

- 新しい設計文書・節は、対応する [TASK](task.md) の項目と受入条件がある場合だけ追加する。対応項目がない検討は後続バックログへ一行で置く。
- 文書の追加・拡充より、基準Worldで縦に一本通す実装と検証を優先する。「設計した」ことと「動いた」ことを混同しない。
- 既存文書で足りる場合は新文書を作らず、担当文書へ追記する。

## 設計文書

| 文書 | 担当範囲 |
| --- | --- |
| [vision.md](vision.md) | ビジョン、原則、判断基準 |
| [architecture.md](architecture.md) | Client / World Runtime、Local / Remote、State、WorldAction、Authority |
| [object-model.md](object-model.md) | World / Room、Object、Entity、ObjectGroup、Prefab |
| [object-behavior.md](object-behavior.md) | Object固有の振る舞い、操作Callback、抽象化の判断 |
| [core-boundaries.md](core-boundaries.md) | Core・Plugin・外部サービスの責務、Avatar Runtimeの配置 |
| [extensions.md](extensions.md) | Plugin API、依存関係、Runtime Extension、PluginGroup |
| [compatibility.md](compatibility.md) | v2以降の安定API、Version、互換性・移行・適合試験 |
| [ui-architecture.md](ui-architecture.md) | Platform / World / Contextual UI、HUD、標準UIのPlugin置換 |
| [content-and-distribution.md](content-and-distribution.md) | World / Asset / Avatar / Plugin Package、配布とロード |
| [libraries.md](libraries.md) | Metaroom外でも使える独立Library |
| [physics-and-collision.md](physics-and-collision.md) | 3D移動、衝突、Character Controller、物理方式 |
| [interaction.md](interaction.md) | 操作領域、候補選択、自動接近、再検証 |
| [presentation-lifecycle.md](presentation-lifecycle.md) | PWA復帰、描画資源の所有・再生成・予算 |
| [rendering.md](rendering.md) | オンデマンド描画、継続活動、部分更新の検討 |
| [rendering-optimizations.md](rendering-optimizations.md) | 現行の軽量化実装、Three.js標準機能、未実装候補の棚卸し |
| [replication-and-presentation.md](replication-and-presentation.md) | State同期、アニメーション、Seed、パーツ状態 |
| [world-navigation.md](world-navigation.md) | Portal、World間接続、Gateway、Federation |
| [source-layout.md](source-layout.md) | `src/` の責務別構成と移行案 |
| [catalog.md](catalog.md) | 規模・Hook・取得量の計測結果 |
| [context-inventory.md](context-inventory.md) | Pluginに渡す `context` の項目と安定性 |

## Research

論文、公式資料、実装事例、技術記事は [research/README.md](research/README.md) から参照する。Researchは判断材料であり、Metaroomの仕様そのものではない。

## 現行実装の記録

- [現行アーキテクチャ](../architecture.md)
- [現行Object Model](../object-model.md)
- [現行World Runtime](../world-runtime.md)
- [Git履歴・状態所有者・性能のレビュー](../design-review-and-history.md)

これらは現行実装の記録であり、v2仕様の正本ではない。
