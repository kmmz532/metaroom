# metaroom のアーキテクチャ

## この文書の読み方

この文書は **現在の実装** を説明する。将来の World Runtime 構想は [world-runtime.md](world-runtime.md)、オブジェクトの分類と抽象化の判断基準は [object-model.md](object-model.md)、状態の所有者・空間境界・Git 履歴に基づく改善点は [design-review-and-history.md](design-review-and-history.md) を参照。

オブジェクト階層は確定で実装済みである: `WorldObject > StaticObject / EntityObject > AvatarEntity`。例外の土台を作らない。`LocalWorldServer` など未導入の概念を実装済みであるかのように当てはめない。

## プロジェクトの構成

metaroom は Three.js を使ったブラウザー向けの 3D 空間基盤である。現在はクライアント側の描画・プレイヤー制御・プラグイン機構と、PeerJS による P2P マルチプレイを中心に構成されている。

```text
利用アプリケーション
├── ワールド定義（Three.js の表示物、衝突形状、座席、部屋）
├── プラグインの選択と設定
└── metaroom
    ├── コア（アプリ、描画、入力、プレイヤー、UI、登録機構）
    ├── @metaroom/avatar（アバター形式の読み込み・変換）
    └── @metaroom/p2p（P2P 接続）
```

`@metaroom/avatar` と `@metaroom/p2p` は、metaroom コアから独立して利用できるパッケージとして扱う。

## 現在の主要な責務

| 領域 | 現在の実装 | 主な責務 |
| --- | --- | --- |
| アプリケーション | `src/app.js` | Three.js Scene/Renderer、UI、設定、プラグインホスト、描画ループ |
| プラグイン基盤 | `src/plugins.js` | Registry、Hooks、プラグインの登録・解除 |
| ワールド内の物 | `src/world/objects.js` | ObjectType から Three.js Object を生成し、配置・撤去・trait 適用 |
| 部屋 | `src/world/areas.js` | 現在部屋の範囲、衝突・支持面の取得、表示対象の切り替え |
| プレイヤー | `src/player/player.js` | ローカルプレイヤーの入力、移動、視点、着席、描画などの組み立て |
| キャラクター共通処理 | `src/player/character.js` | ローカル・リモート・AI に共通する移動、着席、姿勢、エモート、状態再生 |
| 移動 | `src/player/movement.js` | 歩行、走行、ジャンプ、姿勢、空間クエリとの連携 |
| 着席 | `src/player/sitting.js` | 座席探索、着席・立ち上がりの状態遷移 |
| 近くの操作 | `src/player/player-interaction.js` / `src/interaction/actions.js` | interactable 登録から操作候補を選び、実行 |
| マルチプレイ | `src/plugins/multiplayer/multiplayer.js` | P2P セッション、参加者、アバター状態、共有する物の通信路 |
| シミュレーション時計 | `src/simulation-clock.js` | 描画ループとは別に定期処理を進めるための時計 |

## 現在の Object / Room モデル

現在の `src/world/objects.js` は配置個体を `StaticObject`（`WorldObject` の子、原則固定配置）として管理し、座席・colliderを個体へ結び付ける。分類軸は原則固定かどうかであり、共有するかどうかではない。例外的に表示内容などを共有しても分類は変わらず、座標が動く・共有されるようになった時点で `EntityObject` へ昇格しうる。

現状は主に次の登録データと生成処理で構成される。

- `object-type`：`create(params, def)` で Three.js の Object3D を生成する型。
- `object-trait`：生成された Object3D に性質を適用する処理。
- `object`：配置する物の ID と型、位置、回転、パラメーター、trait の値を持つ定義。
- `room`：オブジェクト定義と部屋定義をまとめ、`loadRoom()` で登録する単位。
- `room`：歩行可能範囲、衝突・支持面、表示グループ、ロード準備などを持つ部屋定義。旧AreaはRoomへ統合済みで、登録先・フック（`room:enter` 等）・portal API（`room()`）まで一本化した。

現在の標準 trait は `seat`、`movable`、`collider`。椅子のように `seat` と `movable` を同時に持つ物もある。プラグインは `object-trait` を追加できる。

この trait は、将来検討している Entity Component と同一ではない。現状の trait は、生成済みの Three.js オブジェクトに対して登録処理を適用し、座席一覧・可動物 Map・衝突形状などの既存システムへ接続する仕組みである。状態の所有、更新順序、保存形式を備えた汎用 Component Runtime ではない。

`defineRoom()` の部屋が空間性質と置く物を両方持ち、独立したシミュレーション空間（Dimension相当）ではない点は変わらない。

## プレイヤーとキャラクター

現在の `createCharacter()` は、ローカルプレイヤー、リモート参加者、AI の仲間で共通する「1人分のキャラクター処理」を生成する関数である。Three.js の Actor を受け取り、移動・着席・姿勢・歩行・エモート・受信状態の再生をまとめる。

身体は `AvatarEntity`（`EntityObject` の子）である。プレイヤーは「参加者が操作する AvatarEntity」で、`createPlayer` の戻り値そのものが AvatarEntity 実体であり、`context.player` は同じ実体を指す。NPCは `app.objects.add(new AvatarEntity({...}))` で置ける。階層と同期経路は別で、プレイヤーと遠隔は共有Entity（EntityWorld）には登録しない。

## プラグイン基盤

`src/plugins.js` は、汎用的な登録先、Hooks、プラグインのライフサイクルを提供する。

- Registry：ID 付きの値を登録・取得・解除する。
- Hooks：通知（on/emit）、値の変換（filter/applyFilters）、実行可否の判定（guard/check）。
- Plugin Host：`setup(context)` を実行し、登録したフックや項目を unload 時に解除する。

現在の Plugin Context は `scene`、`camera`、`player`、UI などクライアント機能と結び付いている。将来の Server Plugin や Shared Module の境界はまだ実装されていない。詳細は [plugin-api.md](plugin-api.md)。

## 現在のマルチプレイ

現在の multiplayer プラグインは `@metaroom/p2p` の Star Session を利用するホスト中継型の構成である。

- 参加者の位置・向き・姿勢・動作は状態データとして送られ、ホストが中継する。
- 参加者のアバターは別途交換・共有する。
- プラグインが `context.entities` に置いた物は、規則をホストで実行して状態を確定する。操作した参加者の画面では同じ規則を先に実行し、確定した状態で補正する（`src/world/entity/`）。

ただし、現在のホストは汎用的なワールドシミュレーション全体を権威的に実行しているわけではない。アバターの移動・姿勢はキャラクター状態の送受信・再生として扱われる。機能ごとに状態の所有者と確定者が異なるため、今後の World Runtime 設計ではこの実態を踏まえて責任を整理する。

## 描画とシミュレーション

Three.js の Scene / Object3D は現在のワールド構築と表示の中心にある。`static-batch.js` など、描画効率を目的とした仕組みもある。

`createSimulationClock()` は setTimeout ベースで約 33 ms 間隔の tick を提供し、描画フレームとは別に処理を進められる。ただし、これが現時点でワールド全体の Entity/System を更新する汎用 Simulation Runtime になっているわけではない。

## 入力と対応デバイス

プレイヤー入力は Keyboard / Mouse だけでなく、タッチ操作にも対応する。

- タッチ用バーチャルスティックで移動し、タッチボタンでジャンプ・着席・しゃがみ・伏せを操作する。
- 2本指のピンチ操作で視点をズームする。
- `src/input/gamepad.js` は Gamepad API の標準配置を読み取り、`gamepad` プラグインが操作へ接続する。
- `vr` プラグインは WebXR の VR 入力を扱う。

タッチ入力の実装は `src/input/touch.js` と `src/player/player.js` にある。サンプルの操作UIは `sample/index.html` と `sample/style.css` で提供する。したがって、MetaroomはPC専用ではなく、タッチ端末向けの入力経路も持つ。ただし、端末ごとの描画性能やブラウザー互換性まで一律に保証するものではない。

## 描画・Simulationと負荷調整

描画と非描画処理は別の仕組みで制御する。

- `src/render-pacing.js` は操作・カメラの変化に応じて描画頻度を調整する。静止時は30 fps、長時間静止時は15 fpsを目安とする。
- `src/render-quality.js` はフレーム間隔を見て、`auto` 設定時に描画解像度を段階的に調整する。
- `src/simulation-clock.js` は `requestAnimationFrame` に依存しない定期Tickを提供する。バックグラウンドでは間隔を延ばし、復帰時に長時間分の処理をまとめて再生しない。
- `src/world/area-warmup.js` は部屋の構築・素材ロード・シェーダー準備を段階的に進め、移動時の急な負荷を抑える。
- `src/redraw-budget.js` は反射など追加描画の実行頻度を、実測コストに応じて制限する。

これらは負荷を抑えるための個別機構であり、非表示の部屋内の全オブジェクトを時間ベースでSimulationする汎用World Runtimeが完成していることを意味しない。

## 将来の設計文書

- [world-runtime.md](world-runtime.md)：Local / Remote の実行境界、P2P の位置付け、プロトコルと移行方針。
- [object-model.md](object-model.md)：確定したオブジェクト階層（WorldObject > StaticObject / EntityObject > AvatarEntity）、Interface・Component の導入基準。

将来構想と現状実装を混同せず、既存機能を壊さない段階的な移行を前提とする。
