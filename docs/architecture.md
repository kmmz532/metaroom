# metaroom のアーキテクチャ

## この文書の読み方

この文書は **現在の実装** を説明する。将来の World Runtime 構想は [world-runtime.md](world-runtime.md)、オブジェクトの分類と抽象化の判断基準は [object-model.md](object-model.md)、状態の所有者・空間境界・Git 履歴に基づく改善点は [design-review-and-history.md](design-review-and-history.md) を参照。

現在のコードに、まだ存在しない `WorldObject` / `Entity` / `Component` / `LocalWorldServer` などの概念を実装済みであるかのように当てはめない。これらは段階的な設計候補である。
