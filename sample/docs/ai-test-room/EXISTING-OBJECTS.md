# EXISTING-OBJECTS — 既存展示・仕組みの一覧

ここは、AIテストルームに**すでに存在する展示や共通設備を調べたいときだけ**参照するカタログ。新しい展示を作るAIは、重複確認や再利用が必要な場合を除き、最初から読む必要はない。

内容は変わるため、一覧より現在のソースコードを正とする。

## ルームの構造

- `layout.js`: A〜Lの12室、床・壁・開口部・衝突判定。
- `index.js`: 展示 installer の組み立て、共通ヘルパー、部屋・ポータル登録。
- `gallery-signs.js`: 案内板、星のアトラス、作者名札。
- `network-campus.js`: ギャラリー西側の独立敷地、共有広場、外構、歩行経路。
- `texture-utils.js`: 展示で共有するテクスチャ生成処理。

## 既存展示

| ファイル | あるもの・主な機能 |
| --- | --- |
| `common-exhibits.js` | 日記、読書灯、植木鉢、中央彫刻、作業台など |
| `science-exhibits.js` | 光学、振り子、定常波、ハーモノグラフ、モアレ、磁場、遠近レリーフ、離散運動、セルオートマトンなど |
| `workshop-exhibits.js` | モザイク、石庭、記憶ゲーム、ミニ劇場、休憩所とベンチ |
| `globe-browser.js` | 地球儀ブラウザ |
| `weather-dome.js` | 天気ドーム |
| `dream-aquarium.js` | 夢の水槽 |
| `meteor-strike.js` | 流星ストライク。ターン制ゲーム、スコア、ランキング、MetAI参加、マルチプレイ同期 |
| `resonance-nodes.js` | Logic & Gravity Sandbox の共鳴ノード |
| `reaction-table.js` | 反応拡散テーブル、波紋、音 |
| `flock-lantern.js` | 群れて動く吊り灯籠 |
| `peg-drop.js` | ピンボード形式のゲーム |
| `modular-sandbox.js` | ブロックごとの操作で直接選択し、ラベル付き操作でグリッド移動・回転・色変更・初期化できる組み立て台（作成: plamo-3.1-prime） |
| `network-lab.js` | 西棟プラザ北西の独立したネットワーク実習棟。LANケーブル、L2スイッチ、サーバーをつなぐ初回ミッション |
| `casino.js` | 西棟プラザ南東の独立したGolden Hall。スロット、ルーレット、ブラックジャック |
| `network-campus.js` | カジノとネットワーク棟を置く大きな敷地、前庭、案内板、舗装・植栽・照明 |

## 追加されたNPC

- `npc.js`: 空き部屋Kに標準VRMアバターのNPCを配置する。9m以内でだけ表示・アニメーションを更新し、10mを超えると非表示にする。ホログラムから選べるモデルIDだけをマルチプレイで同期し、VRM本体の転送は行わない。

## 再利用を検討できる仕組み

- **座席:** `workshop-exhibits.js` がベンチを作り、座席情報を共通の `seats` に登録している。AI・プレイヤーの着席連携を確認する参考になる。
- **操作:** 各展示は `exhibit()` を通じて interactable を登録している。
- **描画:** `index.js` の `box()`、`material()`、`canvasTexture()` や `texture-utils.js` を参照できる。
- **ゲーム:** `meteor-strike.js` はターン管理・共通判定・スコア表示・マルチプレイ同期・MetAI連携の例。
- **AIとの連携:** `extrapack/src/plugins/ai-companion/` に MetAI 本体とゲーム連携の契約がある。

## ソース

- [ルームの組み立て](../../rooms/ai-test-room/index.js)
- [配置と座標](../../rooms/ai-test-room/layout.js)
- [展示ディレクトリ](../../rooms/ai-test-room/)
- [MetAIプラグイン](https://github.com/kmmz532/metaroom-extrapack/tree/main/src/plugins/ai-companion)
- [AIテストルーム開発ガイド](NEW-OBJECT.md)
