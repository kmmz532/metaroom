# V2以降の互換性と更新

**方針（安定性区分は実装済み、残りは候補）**。v2の公開までは互換性を維持しない。旧入口と旧形式のデータの読込は残さず、変更と同時に削除する。以下はv2の公開後の方針である。v2以降はRoom / World / Plugin制作者が更新に追従しやすくしつつ、Coreの再設計・最適化を妨げない。全バージョン・全Pluginの無変更動作を保証する方針ではない。互換性のための新しい仕組みを増やすより、Coreとデフォルト付属Pluginの変更が既存コンテンツへ波及しない構造を優先する。

## 1. 何を安定させるか

| 対象 | 方針 |
| --- | --- |
| Core | 制作者が広く利用する公開契約を維持する。内部のデータ構造・アルゴリズム・配置は自由に変更できる。 |
| デフォルト付属Plugin | 他のRoom/Pluginが利用する機能のうち、公開すると判断した契約をCoreと同じ基準で設計する。標準配布のVersionと共に管理し、全内部関数やHookを保証しない。 |
| 一般Plugin同士 | 現行の関数export、import、`context.plugin(id)` 等を基本とする。依存先の作者同士で契約と更新を管理し、Coreが全APIにVersion登録・Proxy・Adapter・Capability交渉を強制しない。 |

| 種別 | 方針 |
| --- | --- |
| Stable | 公開入口、型・Schema、ID、意味、単位、座標、Lifecycle、代表的な失敗時の挙動を契約にする。同一API major内では破壊を避け、廃止・変更時は代替と移行情報を示す。 |
| Experimental | 試作中のAPI・Hook・Provider。変更・削除を許容し、安定APIとの差を公開する。 |
| Internal | Coreの実装、内部Hook、内部ファイル、私的State。参照できる場合も互換性を保証しない。高度なPatchingも原則この扱い。 |

現行の割り当て（V2-09、実施済み）: 入口（`src/index.js` とscript版）から出る全名前を `src/api-stability.js` で stable / experimental に分類し、未分類の公開はテストで弾く。`apiStability(name)` で引ける。Internalは `src/` 配下の個別モジュール直接import（package exportsの `./*`）で、互換性を保証しない。基準Worldの共有接続（`?share=*`）と診断APIは experimental 扱い。

Stableに割り当て済みなのは起動・player・プラグイン基盤（Manifest/PluginGroup含む）・Room/Object登録・共有の土台・共有する物（`EntityObject`・`Component`・`ObjectView`）・アバター読み込みで、正本は `src/api-stability.js`。便利そうな内部関数はstableにしない。APIの名前を維持しても挙動が変われば実質的に破壊となる（例: 操作距離の基準、座標系、Event順、非同期化）。ただし不正操作・データ損失・脆弱性を生む動作まで維持しない。

### 現行との違い

- package.jsonの `./*` exportで内部モジュールまでimportできる。例えばWhich Shojiは `metaroom/static-batch.js` やUI内部モジュール、他SampleのAPI/実装を直接参照する。
- `src/plugins.js` は `id`、`requires`、`setup`、登録解除とAPI参照を提供し、Manifestのversion範囲検査と安定性区分は入った。contextは担当API（`context.ui` / `context.render` / `context.input` / `context.player`）へ整理済みで、内部項目は出さない。
- 保存Versionが付く個別機能はあるが、共通のWorld/Pluginデータ移行は未完成。

v2では公開入口を限定し、内部アクセスは明示的な非保証区分にする。動的拡張やThree.js直接利用を禁止するわけではない。描画専用拡張はRenderer固有APIに依存してよいが、論理Worldの永続データやルールまで特定Rendererに依存させない。Sample専用実装を横断してimportする場合も、それが再利用を想定した契約か、単なる内部共有かを区別する。

### 変更に強く、理解しやすい境界

情報隠蔽の目的は、値を見えなくすることではなく、変更されやすい判断を一箇所に集め、利用者が理解・変更する量を減らすこと。公開範囲を狭くするだけでは不十分である。

| 変更が想定される箇所 | 残したい契約 | 不要な抽象化の例 |
| --- | --- | --- |
| 空間Index・物理方式 | 座標、形状、衝突/距離/到達性の意味。物理・操作結果を直接取得できる。 | 全Vec3/Colliderを個別getterや中継クラスで包む。 |
| Portal・場所メニュー | 名前付きDestinationと遷移結果。準備・Spawn・復帰を共通処理が担う。 | 移動の細かい内部手順を各Roomに公開、または経路ごとにFacadeを重ねる。 |
| 描画・Asset | 表示に必要なObject/Asset定義と寿命。Three.jsの固有機能が必要なら明示的に直接扱える。 | Three.js全APIを独自APIで再実装する。 |
| 標準Plugin（音声、UI、Avatar等） | 制作者が必要とする音の再生、UI項目の追加、Avatar参照等の機能。 | 各関数を汎用Service RegistryやVersion別Proxyに登録する。 |

- 意味・単位が安定した小さなデータは普通の値/構造として公開してよい。所有者が状態の妥当性・同期・寿命を保証する必要がある変更のみ、関数やWorldActionを通す。全ての読み書きをgetter/setter化しない。
- 内部にも直接の関数呼び出し・明示的import・単純なデータを優先する。中継、文字列dispatch、巨大なcontext、万能な設定を追加して利用者/実装者双方の理解を難しくしない。
- 公開契約は既存の複数の用途を簡潔に表現できる範囲で設計する。Optionalな項目の追加・独立した機能の合成を優先し、既存の意味・既定値は意図なく変えない。予測だけで将来機能を作ったり、使い方を早期に固定したりしない。
- 高度なアクセスや観測は非保証の入口・Inspectorなどとして用意できる。利用者が内部を知る必要のある必須操作は、隠すのではなく分かりやすく公開する。
- 不具合を設計で防ぐ。未指定の項目は既定値で動くか、登録時に理由付きでエラーにする。黙って候補から外れる、黙って何も起きない形は作らない（例: 座席の床の高さ未指定で座れなかったトロッコ）。
- 古い使い方が残ったら実行時ではなく読み込み・テストで分かるようにする。contextの形を変えたら、古い形を使うコードはその場でエラーになること。
- 名前とIDを分ける。IDは不変で、表示名は言語ファイル側に置く。表示名の変更で参照が壊れてはいけない。
- 失敗したら理由を返す。黙って何も起きない、理由なく拒否する、はしない。拒否には理由のコードと、人が読める説明を付ける。
- 既定値を強くする。何も書かなくても動く形を基本にし、書いた項目だけが効く。
- 新しい境界・抽象化は、取り除ける複雑さや重複・変更波及が、その境界自体の説明/実装/性能コストに見合う場合にだけ採用する。内部の整理は互換性層を増やすことと別である。

### 根拠となる資料

- D. L. Parnas (1972), [On the Criteria To Be Used in Decomposing Systems into Modules](https://doi.org/10.1145/361598.361623): 処理順ではなく変更されやすい設計判断を基準に分ける。不要な順序などの保証は将来の実装を制約する。
- John Ousterhout, Stanford CS190 [Modular Design](https://web.stanford.edu/~ouster/cgi-bin/cs190-winter18/lecture.php?topic=modularDesign): 小さいインターフェースで豊かな機能を提供するDeep Module。処理を素通しするだけの層や過度な小分割を避け、現在の用途を簡潔に表現する。
- Martin Fowler (2015), [Yagni](https://martinfowler.com/bliki/Yagni.html): 未使用の将来機能・抽象化を維持する費用を考慮する一方、変更しやすくするリファクタリングは継続する。
- [Go 1 compatibility](https://go.dev/doc/go1compat): 公開仕様の互換性と、未定義の挙動・不具合の修正を区別する。
- [Software Engineering at Google, Ch. 1](https://abseil.io/resources/swe-book/html/ch01.html), Hyrum's Law: 文書上の保証外でも利用者が観測した挙動に依存し得る。広く使う契約の変更には実際の利用例・適合試験を重視する。

いずれもMetaroomで特定の抽象層の追加や性能向上を実証する資料ではない。実際の設計比較は [maintainability.md](maintainability.md) を参照。

## 2. Versionを混同しない

| Version | 意味 |
| --- | --- |
| Core release | Metaroom本体の配布・実装Version |
| Platform API version | Room/Pluginが利用するCoreと標準付属Pluginの公開契約。Coreとは必ずしも同じ番号にしない。 |
| Package version | World / Plugin自身のリリース |
| Data schema version | World定義、保存Snapshot、個別Pluginの永続データの形式 |
| Protocol version | Client/Host間の通信形式と意味 |

共有する物の保存データは、物の `id`・部品の名前・`state` の項目名で対応させる。順番には意味を持たせない。定義に増えた項目は最初の値で補い、なくなった部品の分は捨てる。このため、項目と部品の追加・並べ替えではVersionを上げない。既存の項目の意味を変える場合は、新しい項目名にする。1つの物の定義の変更で、ほかの物の復元を止めない。

配布時の最小ManifestはPackage ID、Package version、必要なPlatform API versionの範囲、必要なPlugin IDを扱う。一般Plugin同士の依存宣言は現在の方式を基本とし、関数ごと/ProviderごとのVersion管理は必要な独立配布者が自ら選ぶ。Runtime/権限・必要機能等は [extensions.md](extensions.md) を参照。データには対応するschema versionを明記する。機能単位の互換はCapabilityを確認し、Core release番号で機能の有無を推測しない。

例（名前・値は候補、実行APIではない）:

```json
{
  "id": "example.room",
  "version": "1.2.0",
  "requires": {
    "metaroomApi": "^2.0.0",
    "plugins": ["example.inventory"]
  }
}
```

この例のpluginsは必要なPlugin IDを表すだけである。独立した配布・更新が必要になればPackage version/hashの固定等を検討する。形式・名前はV2-09の試作で決める。範囲表記だけで動作を保証せず、実行前の検査と適合試験を併用する。

## 3. 更新時の振る舞い

- **同じAPI major**: 新しい任意機能を追加する。古い呼び出しが同じ契約で動くようにする。内部実装・性能・描画資源は自由に変更できる。
- **新しいAPI major**: 破壊的変更を許容。変更点、代替API、修正例、影響するデータ/Protocol、対応表を記録する。
- **変更の回避**: 既存の公開契約を新しい実装が直接満たす、または独立機能を追加する方法を最初に検討する。制作者への修正負担が大きい場合に限り、簡単な旧名・引数変換などの一時的な互換Adapterを例外として検討する。
- **意味が異なる差分**: 物理・Authority・描画等で安全に変換できない場合は無理に互換対応しない。Pluginの更新を要求し、ID・要求Version・提供Version・原因を表示する。
- **非対応Package**: 互換性の分からないコードを試しに実行しない。依存検証前のモジュール評価で副作用が起きない配布/ロード方式を検討する。任意機能は縮退、必須機能は該当World/Pluginの起動を拒否。他のWorldや保存データは維持する。
- **旧環境**: 必要ならバージョン固定で旧Worldを実行できる配布方式を検討する。旧Runtimeを無期限に保守・主Runtimeに同梱する約束ではない。セキュリティ修正とサポート終了を考慮する。

配布・PWA更新では、実行中のClient、Service Worker、Asset、Host Protocol、保存形式のVersionが同時に変わると仮定しない。同一Build内の生成物の整合性を検査し、更新取得失敗、オフライン、複数タブの旧版混在、セッション中の更新を検証する。更新・キャッシュ復旧は既存保存データを暗黙に削除しない。旧Buildへの復帰時に新版データを破損させないことを含めて、公開前に復旧手順を実証する。

互換Adapterは持続的な負債になり得るため原則導入しない。追加する場合は対象・理由・廃止または再評価条件・テストを明示し、互換経路同士を連鎖させない。Core公開APIの意味を保つ実装の変更と、RendererやTransportと接続する通常の境界は、旧API互換用Adapterとは別である。必要なら意図的な破壊的変更と移行手順を選ぶ。

## 4. コードとデータの互換性を分離

Roomコードが実行できること、以前のWorld/保存をロードできること、異なるClient同士が通信できることは別の保証である。

- Room/Entity/Component/Portal等は意味の安定したIDを持ち、ファイル名・配列index・描画Meshを永続IDとしない。必要に応じて旧IDから移行する。
- データ移行は旧版→新版の小さな関数として、Runtime/GPU/DOM外で検証できるようにする。元データのバックアップ、変換結果の検証、成功後に切り替えを行う。失敗時は元データを保持。古いRuntimeで新版データを書き戻せるとは限らない。
- 未知Pluginのデータは実行せず保持/Exportできる設計を検討する。意味不明な値を黙って既定値に置き換えない。
- Client/HostはProtocolと必須Capabilityを接続時に確認する。同じAPI versionを使うことは通信互換を意味しない。交渉して実際に対応するVersionで接続するか、操作前に拒否する。

詳細: [Architecture](architecture.md)、[Content](content-and-distribution.md)、[Replication](replication-and-presentation.md)。

## 5. V2のうちに用意する最小セット

1. **公開契約の目録**: 公開entry point、Type/Schema、安定性、Lifecycleとエラー。他は内部として整理する。JSDoc/型定義と生成可能なAPI一覧を優先し、手作業の重複ドキュメントを増やさない。
2. **最小Manifestと検査**: Room/WorldとPluginのVersion要件、ID、依存、互換性診断。不明なVersionを成功扱いしない。複数Worldを作る段階で実証。
3. **後方適合fixture**: 最小のRoomと独立Pluginを公開入口だけで作成する（V2-10）。リリース版を小さな固定fixtureとしてGitに保持し、内部変更と同時に都合よく書き換えない。次のRuntimeで起動、移動、登録、状態変更、保存、停止をテスト。対応を明示したVersionだけを検証対象とする。
4. **データ形式の境界**: Version付きSnapshotと変換・拒否のテストを一装置で用意する（V2-06）。まだ存在しない旧版の複雑な移行基盤は作らない。
5. **互換性の報告**: API差分、廃止予定、実際に動作検証したVersion、診断/移行手順をリリース単位で残す。

公開契約の有効性は、最小Room/Pluginを固定したままCore内部のデータ構造・Portalの準備方法・標準付属Plugin実装のいずれかを実際に変更して確かめる。外部修正の件数、必要な新規API/Concept、互換Adapter数、実装を追う際の読込経路、同条件での性能を比較する。外部の無変更動作だけでなく、内部変更の容易さも受入条件にする。

Version検査はロード時に行い、通常処理にVersion分岐を散在させない。毎フレームの追加レイヤー・複製、常駐メモリ、初回ダウンロードを無計測に増やさない。互換経路が例外的に必要な場合は通常経路と同条件で比較する。

MVPでは将来の全Version互換ではなく、公開境界・検査・固定fixture・保存拒否の最小実証を求める。旧major Adapter、Mapping/Mixin、Launcher、動的依存解決、複数Runtimeの同梱は必要になった時点で個別判断する。
