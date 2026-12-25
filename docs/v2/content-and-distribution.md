# v2 Content と分散配布

## 1. 目的

コンテンツが増えても Metaroom Core の配布容量・初回ロード・メモリ・GPU 負荷が無制限に増えないようにする。ワールド・アバター・プラグインを利用者や運営者が管理できる形を目指す。

## 2. 配布単位

| Package | 内容 |
| --- | --- |
| Metaroom Core | World Runtime、共通Asset Lifecycle、描画・入力基盤、Plugin Host等。特定形式のLoaderを全て内蔵するとは限らない |
| World Package | ワールド定義、Object / Group 構成、ルール、依存アセット |
| Asset Package | モデル、テクスチャ、音声など |
| Avatar Package | アバターのモデル、メタデータ、表現設定 |
| Avatar Format Provider | VRM / MMD / FBX / glTF等の形式別Loader・変換処理。Plugin / PluginGroupとして提供する候補 |
| Plugin Package | 拡張機能、対応 Runtime、必要権限 |
| PluginGroup | 複数Pluginの構成・Version条件・依存情報をまとめた配布単位 |
| Server Runtime / Package | 運営者が選択する実行環境やワールド固有ルール |

Coreとコンテンツは、同一の配布先を使う場合も更新単位を独立して管理できるようにする。Package/API/Data/ProtocolのVersionの区別と互換性方針は [compatibility.md](compatibility.md) を参照。

## 3. アバターライブラリ

身体は AvatarEntity（確定した階層 `WorldObject > EntityObject > AvatarEntity` の子）である。Avatarの共通Runtime・AvatarEntityの識別契約と、Avatar Management UI、Format Loaderは別の責務として扱う。VRM / MMD等の形式対応は必要な利用者だけが追加できるFormat Provider Pluginとする案を検討する。詳細は [core-boundaries.md](core-boundaries.md) を参照。


アバターを Core の avatars/ に無制限に同梱しない。

- Core には初期アバターや最小限のサンプルだけを含める。
- ユーザーが利用したいアバターを個人ライブラリに追加・管理する。
- 一覧・サムネイル・メタデータとモデル本体を分離する。
- 必要なときに実データを取得し、キャッシュする。
- キャッシュ容量の確認、削除、再取得を可能にする。
- アプリ内ライブラリから始め、将来ランチャーが同じ Package を管理できるようにする。

ライブラリのアカウント同期・共有範囲は未決定。

## 4. Discover から Dispose

コンテンツの処理段階を分ける。

1. Discover：メタデータ・Manifest を取得。
2. Download：必要 Package をキャッシュへ取得。
3. Verify：ハッシュ、署名、互換性、依存関係を検証。
4. Load：アセットをデコード・ロード。
5. Instantiate：必要な Object / Entity / Avatar を生成。
6. Simulate：必要な対象だけ更新。
7. Render：表示範囲・品質に応じて描画。
8. Unload / Dispose：不要な実体と GPU リソースを解放。

非表示とシミュレーション停止は同義ではない。描画、ロード、シミュレーションの範囲は別々に設計する。

## 5. 依存関係とキャッシュ

World Package が Avatar Package や Model Package を要求する場合に備え、Manifest に依存 ID とバージョン条件を持たせる。論理 ID と取得 URL を分離し、同じ内容を異なる配布元から取得できる余地を残す。

内容ハッシュをキャッシュキーに使うことを候補とする。重複取得の抑制、更新、破損検出、オフライン利用、容量上限・削除ポリシーを定義する。

ブラウザーでは同一Origin内の複数アプリ/World/PluginやタブがStorage・Cacheを共有し得る。アプリ・World・Plugin・利用者/端末に応じて保存の所有者とキーのScopeを明示する。永続データと再取得可能キャッシュの削除を分け、Quota超過・保存失敗・同時書込・データ消失時のExport/復旧を検証する。名前空間は誤衝突の回避であり、同一Originで実行する任意コードの隔離ではない。

## 6. 分散運営

Metaroom が全ワールドや全アセットをホストする必要はない。個人・コミュニティ・組織が独自ワールド、サーバー、アセット配布元を運営できる方向を目指す。

Metaroom は発見、接続、互換性確認を支援できるが、全てのコンテンツを中央集約しない。

## 7. セキュリティと信頼

外部 Package / Plugin は信頼できるとは限らない。将来の仕様では次を扱う。

- 発行者、配布元、署名、内容ハッシュ
- Plugin が要求する権限と実行環境
- スクリプトの隔離、ネットワーク・ファイルアクセスの制限
- 互換性と最低 Core バージョン
- 更新・失効・削除・報告手段

署名があることだけで安全と判断しない。実行権限とユーザー同意を別に設計する。

## 8. 性能評価

カタログに登録されたアイテム総数だけで実行時負荷を評価しない。次を計測する。

- 同時ロードアセット数
- 実体化 Object / Entity 数
- アクティブなシミュレーション数
- Draw Call、Triangle、Texture / GPU Memory
- 同期対象数と更新頻度
- Package 取得量と初回ロード時間
