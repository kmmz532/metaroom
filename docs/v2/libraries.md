# 独立Library

## 1. 目的

Metaroom向けに開発したコードを、他のWebアプリ、ゲーム、ツールでも使える独立Libraryとして育てる。Metaroomは最初の利用先・実証環境の一つであり、唯一の利用先ではない。

## 2. Library / Plugin / Pack

| 種類 | 役割 |
| --- | --- |
| Library | アプリから関数・クラス・データ契約を直接利用する再利用コード |
| Plugin | 特定アプリのLifecycle、権限、拡張APIに接続して機能を追加 |
| Plugin Pack | 複数Pluginをまとめて配布・導入・更新・削除 |
| Application | UI、ユーザー体験、アプリ固有の状態・運用を組み立てる |

LibraryをMetaroom Pluginから利用してよいが、Library自体はMetaroom Plugin APIに依存させない。必要なAdapterはApplication側または別Packageに置く。

## 3. 設計原則

- Metaroom固有の内部パス、グローバル状態、起動順序、設定ファイルを必須にしない。
- 外部依存、対応Runtime、Browser API等の環境要件を明示する。
- 通信、Storage、Logger、Clock、乱数、進捗通知など環境依存の機能は、可能な範囲で注入可能にする。
- 必要な機能だけをImportでき、不要な依存・ロードを避けられる構成にする。
- UI、Toast、アカウント、Worldモデル、設定保存などアプリ固有の都合はAdapterへ分ける。
- 公開Entry Point、型・JSDoc、利用例を契約としてテストする。
- SemVer、変更履歴、最低Runtime、依存Version、データ形式Versionを管理する。
- 外部入力の検証、サイズ上限、Timeout、リソース解放、信頼境界を設計する。

## 4. 現在のLibrary

| Package | 現状 | 独立利用に向けた主な課題 |
| --- | --- | --- |
| [@metaroom/p2p](https://github.com/kmmz532/metaroom-p2p) | Star Session、PeerJS Adapter、StateSync、SharedLocks、Chunk Transfer、Screen Share等 | Transport / Mediaの契約、Authority前提、PeerJS以外のAdapter適合性、Node / Browser / Worker対応 |
| [@metaroom/avatar](https://github.com/kmmz532/metaroom-avatar) | Three.js向けAvatar処理、Archive、Rig、Bone、Material、Expression、Spring、GLB変換等 | Three.js依存の範囲、VRM Optional化、共有Context、形式ごとのProvider分離、安全な入力制限 |

両Repositoryは現状Version 0.1.0、MIT、ES Moduleを採用し、Metaroom本体はGitHubの特定Commitを参照している。現在の公開API・依存・テストの詳細監査は [research/reusable-libraries-and-packaging.md](research/reusable-libraries-and-packaging.md) を参照。

## 5. 公開・保守

- 公開するEntry Pointを明示し、内部ファイルへの偶発的依存を防ぐ。
- TypeScript型定義またはJSDoc、READMEの最小利用例を整える。
- Browser / Node / Workerの対応範囲を明記する。
- Peer DependencyとOptional Dependencyを用途に応じて選ぶ。
- Test、Lint、Format、Package生成、利用例の実行をCIで確認する。
- SemVer、CHANGELOG、Deprecation、Security Advisoryを運用する。
- MITを基本にし、依存・vendorコードのライセンスとNOTICEを確認する。
- 初期ロードサイズ、Tree Shaking、不要機能の非ロードを計測する。

## 6. 新規Library化の判断

独立した利用者・用途があり、入力・出力・Lifecycleを定義でき、Metaroom固有依存を除去またはAdapterへ隔離でき、独立テストと保守を行う価値がある場合にPackage化を検討する。

Repository数を増やすこと自体は目的にしない。アプリ内の短いHelperや密結合コードは、独立した契約と利用価値ができてから分離する。

## 7. 未決定事項

- npm等の公開先・公開タイミング
- Package名、Scope、Version管理、リリース連携
- TypeScript型定義とJSDocの方針
- P2PのTransport / Media / Authority境界
- AvatarのFormat Provider / Renderer Adapter分割
- Browser / Node / Workerのサポート範囲
- Metaroom外のデモアプリでの導入・利用・破棄テスト
