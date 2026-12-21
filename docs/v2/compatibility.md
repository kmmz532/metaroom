# V2以降の互換性と更新

**方針・候補（未実装）**。現行からv2へのAPI互換破壊は許容する。v2以降はRoom / World / Plugin制作者が更新に追従しやすくしつつ、Coreの再設計・最適化を妨げない。全バージョン・全Pluginの無変更動作を保証する方針ではない。

## 1. 何を安定させるか

| 種別 | 方針 |
| --- | --- |
| Stable | 公開入口、型・Schema、ID、意味、単位、座標、Lifecycle、代表的な失敗時の挙動を契約にする。同一API major内では破壊を避け、廃止・変更時は代替と移行情報を示す。 |
| Experimental | 試作中のAPI・Hook・Provider。変更・削除を許容し、安定APIとの差を公開する。 |
| Internal | Coreの実装、内部Hook、内部ファイル、私的State。参照できる場合も互換性を保証しない。高度なPatchingも原則この扱い。 |

Stableの候補はRoom / Object登録、IDによる状態参照、Command / Interaction、Portal Destination、基本Event、登録解除、必要な表示・UI Providerの入口。契約を先に小さく実証し、便利そうな内部関数をすべて安定化しない。APIの名前を維持しても挙動が変われば実質的に破壊となる（例: 操作距離の基準、座標系、Event順、非同期化）。ただし不正操作・データ損失・脆弱性を生む動作まで維持しない。

### 現行との違い

- package.jsonの `./*` exportで内部モジュールまでimportできる。例えばWhich Shojiは `metaroom/static-batch.js` やUI内部モジュール、他SampleのAPI/実装を直接参照する。
- `src/plugins.js` は `id`、`requires`、`setup`、登録解除とAPI参照を提供するが、version範囲や安定性の契約は統一されていない。contextはservicesも継承し、scene/player等の実装へ手軽にアクセスできる。
- 保存Versionが付く個別機能はあるが、共通のWorld/Pluginデータ移行は未完成。

v2では公開入口を限定し、内部アクセスは明示的な非保証区分にする。動的拡張やThree.js直接利用を禁止するわけではない。描画専用拡張はRenderer固有APIに依存してよいが、論理Worldの永続データやルールまで特定Rendererに依存させない。Sample専用実装を横断してimportする場合も、それが再利用を想定した契約か、単なる内部共有かを区別する。

## 2. Versionを混同しない

| Version | 意味 |
| --- | --- |
| Core release | MetaRoom本体の配布・実装Version |
| API version | Room/Pluginが利用する公開契約。Coreとは必ずしも同じ番号にしない。 |
| Package version | World / Plugin自身のリリース |
| Provider API version | Pluginが他Pluginに公開する契約。Plugin本体のVersionと独立。 |
| Data schema version | World定義、保存Snapshot、個別Pluginの永続データの形式 |
| Protocol version | Client/Host間の通信形式と意味 |

ManifestはPackage ID、Package version、必要なAPI versionの範囲、Required/Optional ProviderとAPI範囲を持つ。Runtime/権限・必要機能等は [extensions.md](extensions.md) を参照。データには対応するschema versionを明記する。機能単位の互換はCapabilityを確認し、Core release番号で機能の有無を推測しない。

例（名前・値は候補、実行APIではない）:

```json
{
  "id": "example.room",
  "version": "1.2.0",
  "requires": {
    "metaroomApi": "^2.0.0",
    "plugins": { "example.inventory": "^1.0.0" }
  }
}
```

この例ではpluginsの範囲はProvider APIを表す。実際に取得・実行するPackage versionは依存解決時に選択し、再現性のため解決済みversion/hashを記録する。形式・名前はV2-09の試作で決める。範囲表記だけで動作を保証せず、実行前の検査と適合試験を併用する。

## 3. 更新時の振る舞い

- **同じAPI major**: 新しい任意機能を追加する。古い呼び出しが同じ契約で動くようにする。内部実装・性能・描画資源は自由に変更できる。
- **新しいAPI major**: 破壊的変更を許容。変更点、代替API、修正例、影響するデータ/Protocol、対応表を記録する。
- **容易な差分**: 旧名・引数・単位などの変換で正しく動かせる場合、必要な旧APIの境界だけに薄いAdapterを用意する。全処理を二重に実装せず、旧APIも新Runtime/Commandへ接続する。
- **意味が異なる差分**: 物理・Authority・描画等で安全に変換できない場合は無理に互換対応しない。Pluginの更新を要求し、ID・要求Version・提供Version・原因を表示する。
- **非対応Package**: 互換性の分からないコードを試しに実行しない。依存検証前のモジュール評価で副作用が起きない配布/ロード方式を検討する。任意機能は縮退、必須機能は該当World/Pluginの起動を拒否。他のWorldや保存データは維持する。
- **旧環境**: 必要ならバージョン固定で旧Worldを実行できる配布方式を検討する。旧Runtimeを無期限に保守・主Runtimeに同梱する約束ではない。セキュリティ修正とサポート終了を考慮する。

互換Adapterは必要性・利益・保守費用・安全性から選ぶ。旧majorを何世代サポートするかは利用状況と実測を基に決める。初期は架空のV3向けAdapterを量産しない。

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

通常のRoom/Pluginの処理にVersion分岐を散在させず、ロード時に検査・Adapter選択を済ませる。毎フレームの追加レイヤーや複製、常駐メモリ、初回ダウンロードを無計測に増やさない。通常経路と互換経路を同条件で比較し、互換性を提供する価値と性能/開発負担のバランスで採否を判断する。

MVPでは将来の全Version互換ではなく、公開境界・検査・固定fixture・保存拒否の最小実証を求める。旧major Adapter、Mapping/Mixin、Launcher、動的依存解決、複数Runtimeの同梱は必要になった時点で個別判断する。
