# MetaRoom v2 設計資料

> このディレクトリは、MetaRoom の次世代アーキテクチャを検討・仕様化するための設計資料である。ここに記載した内容は、明示的に「現行実装」と記したものを除き、実装済み機能ではない。

## 目的

MetaRoom を、ブラウザー単体でも動作し、将来は個人・コミュニティが独自サーバーやコンテンツを運営できる、拡張可能な分散型3Dワールド基盤へ段階的に発展させる。

v2 は一度に全てを書き換える計画ではない。現行コードと既存ユーザーの体験を維持し、設計・データ契約・境界を先に明確にしてから、実例単位で移行する。

## 上位方針

- [vision.md](vision.md)：ビジョン、分散型・モジュール型・軽量型の三本柱、資源適応、設計判断チェックリスト。
- [principles.md](principles.md)：ドメインモデル、OOP、抽象化、状態・同期・拡張の設計原則。

## 設計資料

| 文書 | 内容 |
| --- | --- |
| [architecture.md](architecture.md) | Client Runtime / World Runtime / 配布物の全体構成 |
| [world-model.md](world-model.md) | World、Room、RoomGroup、SubRoom、Area、Level、Surface |
| [object-model.md](object-model.md) | Object、Entity、AvatarEntity、ObjectGroup、ネスト、Prefab |
| [runtime.md](runtime.md) | LocalWorldServer、RemoteWorldServer、Command、Event、同期 |
| [distribution-and-authority.md](distribution-and-authority.md) | 軽量・分散型Runtime、Authority、P2P、拡張モデル |
| [extensions.md](extensions.md) | Public Plugin API、Plugin間API、Plugin Pack、Runtime Extension、Mixin-like Patching |
| [core-boundaries.md](core-boundaries.md) | Coreに必要な基盤、Plugin / Plugin Pack / 外部サービスとの責務境界、Avatar LoaderのPlugin化 |
| [world-navigation.md](world-navigation.md) | 異なるドメイン・運営者のWorld間を移動するPortal、接続引き継ぎ、ネットワーク連携 |
| [replication-and-presentation.md](replication-and-presentation.md) | 意味的・決定的な状態同期、Seedによる動作生成、カスタムアニメーションのパーツ同期 |
| [content-and-distribution.md](content-and-distribution.md) | World / Asset / Plugin Package、アバターライブラリ、分散運営 |
| [migration.md](migration.md) | 現行実装からの段階的な移行、検証項目 |
| [physics-and-collision.md](physics-and-collision.md) | 独自衝突・物理エンジン・ハイブリッド方式の比較 |

## タスク・MVP

- [task.md](task.md)：v2全体の暫定タスクリスト、MVP候補・完了条件・後回しにする機能。

## Research Library

外部エンジン・プラットフォーム・論文・RFC・技術記事を比較し、MetaRoomへの応用と採用しない理由を検討する調査資料は [research/README.md](research/README.md) に集約する。Researchは仕様そのものではなく、設計判断の根拠候補として扱う。

## 現行実装を調べるための資料

- [現行アーキテクチャ](../architecture.md)
- [現行 Object Model の調査と設計レビュー](../object-model.md)
- [現行 World Runtime の設計メモ](../world-runtime.md)
- [Git 履歴・状態所有者・性能に関するレビュー](../design-review-and-history.md)

これらは現行実装の調査記録として残す。v2 の正本は原則としてこのディレクトリに置き、同じ仕様を複数の文書に重複して管理しない。

## 決定状態の読み方

- **方針**：v2 の基本として採用したい方向。
- **候補**：具体的なユースケース・実装調査を経て確定する。
- **未決定**：複数の選択肢があり、まだ結論を出していない。
- **現状**：現在の main で確認できる実装。

設計資料に記述があることは、実装済みであることや、全ての API が確定したことを意味しない。

## 現時点の主要方針

1. ブラウザーだけで動く LocalWorldServer を成立させ、外部バックエンドを必須にしない。
2. 将来の RemoteWorldServer は Go など特定言語に閉じず、公開されたデータ契約で実装可能にする。
3. P2P は廃止せず、データの性質に応じてサーバー方式と併用する。
4. 論理ワールド状態を Three.js、DOM、JavaScriptクラスのインスタンスから分離する。一方、内部のドメインモデルではオブジェクト指向を基本的な表現方法として使う。
5. ObjectGroup はネスト可能にし、建物・階・家具セットを一まとまりとして編集できるようにする。
6. RoomGroup と ObjectGroup は対象と責務が異なるため統合しない。
7. Interface / Component / System を先回りして大量に作らず、クラスを含む通常の設計を基本に必要な抽象化だけを選ぶ。
8. Core とコンテンツを分離し、必要なアセットだけ取得・ロードする。
9. 共通アニメーションは意味的なID等で同期し、まばたき等はSeedから各Clientで生成することを検討する。カスタムアニメーションでは必要なボーン等のパーツ状態を同期する。
10. Pluginは公開APIを基本とし、Runtime ExtensionやMixin-like Patchingは必要性・互換性・権限を検証して導入する。
11. 現行機能を一括置換せず、既存 API の Adapter などを使って段階的に移行する。

## まだ確定していない大きな論点

- Room / SubRoom の正確なライフサイクルと独立性
- StaticObject と Entity の境界
- ObjectGroup の Scale、可視性、ロック、権限の継承
- Prefab の更新・上書き・切り離しの意味
- P2P と WorldServer の権威・所有権の分担
- 外部 Package / Plugin の信頼、署名、権限モデル
- 保存形式、互換性、バージョニング
- PluginのMixin-like Patching方式と互換性保証
- エモート・アニメーションID、Rig互換性、ボーン同期形式
- 標準PRNG、Seed形式、異なるRuntime間の再現性、途中参加時の生成状態復元

これらは実際のユースケースと現行コードの調査に基づいて決める。

## 物理・衝突システム

物理・衝突の方式は未確定とし、独自 Collision System、物理エンジン採用、ハイブリッド構成を実装・計測して比較する。ハイブリッドは有力候補だが、先に結論を固定しない。

比較計画と責務分担は [physics-and-collision.md](physics-and-collision.md) を参照。
