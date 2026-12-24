# Object Model and Mod Extension Research

## Minecraft / Fabric Mixin
FabricのMixinは既存クラスのCompiled Bytecodeを対象に、クラスロード前に変換し、既存処理へのInjection、値の変更、処理の置換等を可能にする仕組みとして説明される。

参考になる点：
- 通常のPlugin APIでは触れない内部処理を拡張できる。
- 大規模Forkせずに既存コードへ介入できる。

コスト：
- 対象クラス・メソッド・Injection Pointの変更に弱い。
- 複数Mixinの適用順や競合管理が必要。
- Stack Traceや実行時の実体が分かりにくくなる場合がある。
- 内部実装への依存が強く、更新コストが高い。
- 不適切な介入は安定性・セキュリティ・デバッグ性を損なう。

MetaRoomへの応用候補：
1. Public Plugin API：公式に公開する安定した拡張点。
2. Runtime Hooks / Middleware：Command処理、生成、保存、同期等の明示的な境界への介入。
3. Mixin-like Patching：内部処理の前後処理・差し替え・条件付き置換。高度な拡張として互換性と競合を管理する。

Java Bytecode MixinそのものをWeb / JS / Goへ移植するのではなく、同じ拡張能力を別の安全な契約として検討する。全関数を無制限に書き換える機構にはしない。

出典：[Fabric Wiki - Introduction to Mixins](https://wiki.fabricmc.net/tutorial:mixin_introduction)（ページはWIP。最新状況を確認する）

## Paper Plugin
PaperのPlugin APIはPluginの設定やScheduler等を利用してサーバー機能を拡張する例を示す。内部Bytecode書き換えとは異なる公開拡張モデルである。

MetaRoomへの示唆：安定APIと内部Patchを別階層にする。SchedulerやEntity lifecycleなど安全に使える処理境界を提供する。Pluginの実行時間、スレッド、Entityの存在期間を明確にする。

出典：[Paper How plugins work](https://docs.papermc.io/paper/dev/how-do-plugins-work/)、[Paper Scheduling](https://docs.papermc.io/paper/dev/scheduler/)

## OOPとComponent
World、Room、Entity、Avatar、Door、Seat等のドメイン概念はクラスとして表現すると理解しやすい。一方、全機能を深い継承階層にする必要はない。
- 種類と安定した共通振る舞いは継承候補。
- 独立能力を複数型へ組み合わせる場合はComponent候補。
- 大量Objectを横断する処理はSystem的なバッチ処理候補。
- ネットワーク・保存用契約はクラスインスタンスから分離。
- Three.js Object3Dを論理Entityの正本にしない。

## CoreとPlugin
Coreに全端末UIやデバイス専用機能を実装する必要はない。Coreは入力イベント、独自UI、Command発行、権限、Plugin lifecycle等を最小限公開する。スマートフォン外部コントローラーやタブレット管理UI等はPluginで実装可能にする。

未解決：Patch対象の識別、前後処理・置換・キャンセルの意味、優先順位、競合検出、Version互換性、隔離・権限・実行時間、Patch失敗時の挙動。